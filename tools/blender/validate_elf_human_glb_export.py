import bpy
import json
import os
import sys
from mathutils import Vector

"""
Re-import source and exported Elf-based Human GLBs and verify whether
the ear vertex edits survived GLB export/import.

Diagnostic only. Does not modify, save, or export any character asset.
Never imports a mannequin or Universal Animation Library content.
"""

def arg_value(name, default):
    if "--" not in sys.argv:
        return default
    args = sys.argv[sys.argv.index("--") + 1:]
    for i, value in enumerate(sys.argv[sys.argv.index("--") + 1:]):
        if value == name and i + 1 < len(sys.argv[sys.argv.index("--") + 1:]):
            return sys.argv[sys.argv.index("--") + 2 + i]
    return default

ROOT = os.path.abspath(arg_value(
    "--root", os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
))
REPORT_DIR = os.path.join(ROOT, "reports", "character_humanization", "export_validation")
RACES = os.path.join(ROOT, "public", "assets", "models", "races")
CASES = {
    "male": ("Elf_Male.glb", "Human_Male_ElfBased_TEST.glb"),
    "female": ("Elf_Female.glb", "Human_Female_ElfBased_TEST.glb"),
}

def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for collection in (
        bpy.data.meshes, bpy.data.armatures, bpy.data.materials,
        bpy.data.images, bpy.data.cameras, bpy.data.lights, bpy.data.curves
    ):
        for block in list(collection):
            if block.users == 0:
                collection.remove(block)

def import_body(path, label):
    if not os.path.isfile(path):
        raise FileNotFoundError(path)
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    imported = [obj for obj in bpy.context.scene.objects if obj not in before]
    body = next(
        (obj for obj in imported if obj.type == "MESH" and obj.name.endswith("_Body")),
        None
    )
    if body is None:
        raise RuntimeError("Could not find *_Body mesh in " + path)
    armatures = [obj for obj in imported if obj.type == "ARMATURE"]
    info = {
        "file": os.path.relpath(path, ROOT),
        "body_object": body.name,
        "vertex_count": len(body.data.vertices),
        "polygon_count": len(body.data.polygons),
        "shape_keys": (
            [key.name for key in body.data.shape_keys.key_blocks]
            if body.data.shape_keys else []
        ),
        "armature_modifiers": [
            {
                "name": mod.name,
                "target": mod.object.name if mod.object else None,
                "show_viewport": mod.show_viewport,
                "show_render": mod.show_render,
            }
            for mod in body.modifiers if mod.type == "ARMATURE"
        ],
        "armature_count": len(armatures),
        "world_matrix": [list(row) for row in body.matrix_world],
    }
    body.name = label + "_BODY_VALIDATION"
    return body, info

def mesh_coordinates(mesh):
    keys = mesh.shape_keys.key_blocks if mesh.shape_keys else None
    if keys and "Basis" in keys:
        return keys["Basis"].data
    return mesh.vertices

def vertex_bounds(mesh, indices):
    coords = mesh_coordinates(mesh)
    return {
        "min": [min(float(coords[i].co[a]) for i in indices) for a in range(3)],
        "max": [max(float(coords[i].co[a]) for i in indices) for a in range(3)],
    }

def find_components(mesh):
    adjacency = [[] for _ in mesh.vertices]
    for edge in mesh.edges:
        a, b = edge.vertices
        adjacency[a].append(b)
        adjacency[b].append(a)
    visited = set()
    result = []
    for start in range(len(mesh.vertices)):
        if start in visited:
            continue
        stack = [start]
        visited.add(start)
        component = []
        while stack:
            current = stack.pop()
            component.append(current)
            for neighbor in adjacency[current]:
                if neighbor not in visited:
                    visited.add(neighbor)
                    stack.append(neighbor)
        if 35 <= len(component) <= 100:
            b = vertex_bounds(mesh, component)
            mn, mx = b["min"], b["max"]
            center = [(mn[i] + mx[i]) * 0.5 for i in range(3)]
            dims = [mx[i] - mn[i] for i in range(3)]
            if 0.055 <= abs(center[0]) <= 0.17 and 1.48 <= center[2] <= 1.80 and 0.045 <= dims[0] <= 0.11:
                result.append(component)
    return result

def compare_meshes(source, candidate):
    src = mesh_coordinates(source.data)
    dst = mesh_coordinates(candidate.data)
    if len(src) != len(dst):
        return {
            "vertex_count_match": False,
            "source_vertices": len(src),
            "candidate_vertices": len(dst),
        }

    source_islands = find_components(source.data)
    ear_indices = sorted({index for component in source_islands for index in component})
    deltas = []
    changed = []
    ear_changed = []
    for index, (a, b) in enumerate(zip(src, dst)):
        delta = (a.co - b.co).length
        deltas.append(float(delta))
        if delta > 1e-5:
            changed.append((index, delta))
            if index in ear_indices:
                ear_changed.append((index, delta))

    source_components = []
    candidate_components = []
    for component_number, indices in enumerate(source_islands, start=1):
        source_components.append({
            "component": component_number,
            "vertex_count": len(indices),
            "bounds_basis": vertex_bounds(source.data, indices),
        })
        candidate_components.append({
            "component": component_number,
            "vertex_count": len(indices),
            "bounds_basis": vertex_bounds(candidate.data, indices),
        })

    return {
        "vertex_count_match": True,
        "source_vertices": len(src),
        "candidate_vertices": len(dst),
        "changed_vertex_count_threshold_1e-5": len(changed),
        "ear_vertex_count": len(ear_indices),
        "ear_changed_vertex_count_threshold_1e-5": len(ear_changed),
        "max_vertex_delta": max(deltas) if deltas else 0.0,
        "mean_vertex_delta": sum(deltas) / len(deltas) if deltas else 0.0,
        "max_ear_vertex_delta": max((delta for _, delta in ear_changed), default=0.0),
        "source_ear_components": source_components,
        "candidate_ear_components_same_source_indices": candidate_components,
    }

def make_render(gender, source, candidate):
    # Render un-deformed mesh data as imported; hide armatures and all non-body meshes.
    for obj in bpy.context.scene.objects:
        if obj.type == "ARMATURE":
            obj.hide_render = True
        elif obj.type == "MESH" and obj not in (source, candidate):
            obj.hide_render = True
    source.hide_render = False
    candidate.hide_render = False
    source.location.x = -0.31
    candidate.location.x = 0.31

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.world.color = (0.035, 0.035, 0.035)

    light_data = bpy.data.lights.new("Validation_Key", "AREA")
    light = bpy.data.objects.new("Validation_Key", light_data)
    bpy.context.collection.objects.link(light)
    light.location = (0.0, -1.8, 1.75)
    light_data.energy = 700
    light_data.size = 2.0

    camera_data = bpy.data.cameras.new("Validation_Camera")
    camera = bpy.data.objects.new("Validation_Camera", camera_data)
    bpy.context.collection.objects.link(camera)
    target = Vector((0.0, 0.0, 1.68 if gender == "male" else 1.61))
    camera.location = target + Vector((0.35, -3.0, 0.03))
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 1.15
    scene.camera = camera
    scene.render.filepath = os.path.join(REPORT_DIR, gender + "_export_validation.png")
    bpy.ops.render.render(write_still=True)

def run_case(gender, source_file, candidate_file):
    clear_scene()
    source_path = os.path.join(RACES, source_file)
    candidate_path = os.path.join(RACES, candidate_file)
    source, source_info = import_body(source_path, "SOURCE")
    candidate, candidate_info = import_body(candidate_path, "EXPORTED_CANDIDATE")
    comparison = compare_meshes(source, candidate)
    make_render(gender, source, candidate)
    return {
        "gender": gender,
        "source": source_info,
        "candidate": candidate_info,
        "mesh_comparison": comparison,
        "render": "reports/character_humanization/export_validation/" + gender + "_export_validation.png",
    }

os.makedirs(REPORT_DIR, exist_ok=True)
results = [run_case(gender, *files) for gender, files in CASES.items()]
report_path = os.path.join(REPORT_DIR, "export_validation.json")
with open(report_path, "w", encoding="utf-8") as handle:
    json.dump({
        "status": "complete",
        "purpose": "Verify exported Basis-shape-key ear geometry using source ear vertex indices, with coordinate bounds measured from Basis data.",
        "source_assets_modified": False,
        "candidate_assets_modified": False,
        "mannequin_imported": False,
        "universal_animation_library_imported": False,
        "results": results,
    }, handle, indent=2)
print("EXPORT VALIDATION COMPLETE: " + report_path)
