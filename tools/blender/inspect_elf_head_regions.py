import bpy
import json
import math
import os
import sys
from mathutils import Vector

"""
Read-only head inspection for the Elf-derived Human model work.

Imports only the existing SwarmLord Elf Male and Elf Female GLBs.
Creates diagnostic PNG renders and a compact JSON report.
Does not modify or export source character geometry.
Never imports the Universal Animation Library or any mannequin.
"""

def argument(name, default):
    if "--" not in sys.argv:
        return default
    values = sys.argv[sys.argv.index("--") + 1:]
    for index, value in enumerate(values):
        if value == name and index + 1 < len(values):
            return values[index + 1]
    return default


ROOT = os.path.abspath(argument("--root", os.path.dirname(os.path.dirname(os.path.dirname(__file__)))))
OUTPUT_DIR = os.path.abspath(argument(
    "--output-dir",
    os.path.join(ROOT, "reports", "character_humanization", "head_inspection")
))
SOURCES = {
    "male": os.path.join(ROOT, "public", "assets", "models", "races", "Elf_Male.glb"),
    "female": os.path.join(ROOT, "public", "assets", "models", "races", "Elf_Female.glb"),
}


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images, bpy.data.cameras, bpy.data.lights):
        for block in list(datablocks):
            if block.users == 0:
                datablocks.remove(block)


def values(vector):
    return [round(float(v), 6) for v in vector]


def make_camera(name, location, target, ortho_scale):
    data = bpy.data.cameras.new(name)
    camera = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(camera)
    camera.location = location
    direction = Vector(target) - camera.location
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    data.type = "ORTHO"
    data.ortho_scale = ortho_scale
    data.lens = 70
    bpy.context.scene.camera = camera
    return camera


def setup_render():
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 1200
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene.world.color = (0.08, 0.08, 0.08)
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "Medium High Contrast"
    scene.view_settings.exposure = 0
    scene.view_settings.gamma = 1
    light_data = bpy.data.lights.new("HeadInspection_Key", "AREA")
    light = bpy.data.objects.new("HeadInspection_Key", light_data)
    bpy.context.collection.objects.link(light)
    light.location = (2.5, -3.5, 3.0)
    light_data.energy = 450
    light_data.shape = "DISK"
    light_data.size = 4


def inspect_head_mesh(obj):
    mesh = obj.data
    head_indices = []
    ear_candidate_indices = []
    head_min = [float("inf")] * 3
    head_max = [float("-inf")] * 3

    # Coordinates are measured in the imported mesh's local space.
    # This broad head envelope captures ears, face, jaw, and scalp;
    # it is diagnostic only and is not used to edit geometry.
    for vertex in mesh.vertices:
        x, y, z = vertex.co
        if 1.45 <= z <= 1.95 and abs(x) <= 0.32:
            head_indices.append(vertex.index)
            for axis, value in enumerate(vertex.co):
                head_min[axis] = min(head_min[axis], float(value))
                head_max[axis] = max(head_max[axis], float(value))
            if 1.48 <= z <= 1.78 and 0.12 <= abs(x) <= 0.32:
                ear_candidate_indices.append(vertex.index)

    polygons = []
    head_set = set(head_indices)
    for polygon in mesh.polygons:
        if all(index in head_set for index in polygon.vertices):
            polygons.append(polygon.index)

    groups = []
    for group in obj.vertex_groups:
        indices = []
        for vertex in mesh.vertices:
            try:
                group.weight(vertex.index)
                indices.append(vertex.index)
            except RuntimeError:
                pass
        if indices:
            count = sum(1 for index in indices if index in head_set)
            if count:
                groups.append({"name": group.name, "head_vertex_count": count})

    return {
        "object": obj.name,
        "vertex_count": len(mesh.vertices),
        "head_envelope": {
            "vertex_count": len(head_indices),
            "polygon_count": len(polygons),
            "bounds_min_local": values(head_min) if head_indices else None,
            "bounds_max_local": values(head_max) if head_indices else None,
        },
        "outer_head_candidate_vertices": len(ear_candidate_indices),
        "candidate_region": {
            "description": "Diagnostic envelope only; not an automatic ear selection.",
            "x_abs_min": 0.12,
            "x_abs_max": 0.32,
            "z_min": 1.48,
            "z_max": 1.78,
        },
        "head_vertex_groups": groups,
        "materials": [material.name if material else None for material in mesh.materials],
    }


def render_character(label, source_path):
    if not os.path.isfile(source_path):
        return {"gender": label, "exists": False, "error": "Source GLB not found."}

    clear_scene()
    bpy.ops.import_scene.gltf(filepath=source_path)
    bpy.context.view_layer.update()

    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    body = next((obj for obj in meshes if obj.name.endswith("_Body")), None)
    if body is None:
        return {"gender": label, "exists": True, "error": "Body mesh not found."}

    report = {
        "gender": label,
        "source": os.path.relpath(source_path, ROOT),
        "exists": True,
        "meshes": [inspect_head_mesh(obj) for obj in meshes if obj.name.endswith("_Body")],
        "renders": [],
    }

    # Keep only head-related character meshes visible. Source geometry is
    # not changed; visibility is limited to this temporary diagnostic scene.
    for obj in meshes:
        if not any(token in obj.name.lower() for token in ("_body", "_eyes", "_hair", "_horns")):
            obj.hide_render = True
    for obj in bpy.context.scene.objects:
        if obj.type == "ARMATURE":
            obj.hide_render = True

    setup_render()
    center_z = 1.68 if label == "male" else 1.62
    views = [
        ("front", (0, -4.0, center_z), (0, 0, center_z), 0.78),
        ("left_side", (-4.0, 0, center_z), (0, 0, center_z), 0.78),
        ("three_quarter", (-2.8, -3.2, center_z), (0, 0, center_z), 0.82),
    ]

    for view_name, location, target, scale in views:
        camera = make_camera("Camera_" + view_name, location, target, scale)
        bpy.context.view_layer.update()
        output_path = os.path.join(OUTPUT_DIR, "{}_head_{}.png".format(label, view_name))
        bpy.context.scene.render.filepath = output_path
        bpy.ops.render.render(write_still=True)
        report["renders"].append(os.path.relpath(output_path, ROOT))
        bpy.data.objects.remove(camera, do_unlink=True)

    return report


os.makedirs(OUTPUT_DIR, exist_ok=True)
results = [render_character(label, path) for label, path in SOURCES.items()]
report = {
    "blender_version": bpy.app.version_string,
    "purpose": "Diagnostic close-up views and head-region vertex statistics for Elf-derived Human planning.",
    "policy": {
        "source_assets_modified": False,
        "source_geometry_modified": False,
        "source_assets_exported": False,
        "universal_animation_library_imported": False,
        "mannequin_imported": False,
        "candidate_human_models_created": False,
    },
    "characters": results,
}
report_path = os.path.join(OUTPUT_DIR, "head_inspection.json")
with open(report_path, "w", encoding="utf-8") as handle:
    json.dump(report, handle, indent=2)

print("\nELF HEAD INSPECTION COMPLETE")
for character in results:
    print("{}: exists={} renders={}".format(
        character["gender"], character.get("exists"), len(character.get("renders", []))
    ))
    for mesh in character.get("meshes", []):
        envelope = mesh["head_envelope"]
        print("  {}: head vertices={} polygons={} outer candidates={}".format(
            mesh["object"], envelope["vertex_count"], envelope["polygon_count"],
            mesh["outer_head_candidate_vertices"]
        ))
    for render_path in character.get("renders", []):
        print("  Preview: {}".format(os.path.join(ROOT, render_path)))
print("Report: {}".format(report_path))
