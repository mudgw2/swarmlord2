import bpy
import json
import os
import sys
from collections import deque
from mathutils import Vector

"""
Diagnostic only: highlights the exact disconnected body-mesh islands selected
by the current ear detector, over the original Elf head. This is intended to
prove whether the detector is selecting the visible ears before any further
geometry edits are attempted.

Imports only the existing SwarmLord Elf Male/Female GLBs.
Does not modify or export source geometry. No mannequin or animation library.
"""

def arg(name, default):
    if "--" not in sys.argv:
        return default
    args = sys.argv[sys.argv.index("--") + 1:]
    for i, value in enumerate(args):
        if value == name and i + 1 < len(args):
            return args[i + 1]
    return default

ROOT = os.path.abspath(arg("--root", os.path.dirname(os.path.dirname(os.path.dirname(__file__)))))
OUT = os.path.abspath(arg("--output-dir", os.path.join(ROOT, "reports", "character_humanization", "ear_topology")))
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

def connected_components(mesh):
    adjacency = [[] for _ in mesh.vertices]
    for edge in mesh.edges:
        a, b = edge.vertices
        adjacency[a].append(b)
        adjacency[b].append(a)
    seen = set()
    result = []
    for start in range(len(mesh.vertices)):
        if start in seen:
            continue
        stack = [start]
        seen.add(start)
        indices = []
        while stack:
            current = stack.pop()
            indices.append(current)
            for nxt in adjacency[current]:
                if nxt not in seen:
                    seen.add(nxt)
                    stack.append(nxt)
        result.append(indices)
    return result

def summarize(mesh, indices):
    coords = [mesh.vertices[i].co for i in indices]
    lo = [min(float(v[a]) for v in coords) for a in range(3)]
    hi = [max(float(v[a]) for v in coords) for a in range(3)]
    center = [(lo[a] + hi[a]) * 0.5 for a in range(3)]
    return {"indices": indices, "count": len(indices), "min": lo, "max": hi, "center": center, "dims": [hi[a]-lo[a] for a in range(3)]}

def detect(body):
    found = []
    for comp in connected_components(body.data):
        s = summarize(body.data, comp)
        if (35 <= s["count"] <= 100 and 0.055 <= abs(s["center"][0]) <= 0.17
            and 1.48 <= s["center"][2] <= 1.80 and 0.055 <= s["dims"][0] <= 0.105
            and s["dims"][2] <= 0.12):
            found.append(s)
    return found

def emission_material():
    mat = bpy.data.materials.new("DIAGNOSTIC_EAR_SELECTION_MAGENTA")
    mat.diffuse_color = (1.0, 0.0, 0.65, 1.0)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    emission = nodes.new("ShaderNodeEmission")
    emission.inputs["Color"].default_value = (1.0, 0.0, 0.55, 1.0)
    emission.inputs["Strength"].default_value = 2.0
    mat.node_tree.links.new(emission.outputs["Emission"], out.inputs["Surface"])
    return mat

def make_overlay(body, components, material):
    selected = set(i for c in components for i in c["indices"])
    faces = [list(poly.vertices) for poly in body.data.polygons if all(i in selected for i in poly.vertices)]
    used = sorted(set(i for face in faces for i in face))
    remap = {old: new for new, old in enumerate(used)}
    verts = [tuple(body.data.vertices[i].co) for i in used]
    remapped_faces = [[remap[i] for i in face] for face in faces]
    mesh = bpy.data.meshes.new("DIAGNOSTIC_EAR_SELECTION_MESH")
    mesh.from_pydata(verts, [], remapped_faces)
    mesh.materials.append(material)
    mesh.update()
    overlay = bpy.data.objects.new("DIAGNOSTIC_SELECTED_EAR_ISLANDS", mesh)
    bpy.context.collection.objects.link(overlay)
    overlay.matrix_world = body.matrix_world.copy()
    return overlay, len(used), len(faces)

def setup_render():
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "Medium High Contrast"
    scene.world.color = (0.06, 0.06, 0.06)
    light_data = bpy.data.lights.new("EarDiagnostic_Key", "AREA")
    light = bpy.data.objects.new("EarDiagnostic_Key", light_data)
    bpy.context.collection.objects.link(light)
    light.location = (2.5, -3.0, 2.8)
    light_data.energy = 500
    light_data.shape = "DISK"
    light_data.size = 3.0

def render_view(label, body, center_z, view, filepath):
    target = body.matrix_world @ Vector((0.0, 0.0, center_z))
    direction = Vector(view)
    camera_data = bpy.data.cameras.new("EarDiagnostic_Camera")
    camera = bpy.data.objects.new("EarDiagnostic_Camera", camera_data)
    bpy.context.collection.objects.link(camera)
    camera.location = target + direction.normalized() * 3.0
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 0.68
    bpy.context.scene.camera = camera
    bpy.context.scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(camera, do_unlink=True)

def run(label, source):
    clear_scene()
    if not os.path.isfile(source):
        raise FileNotFoundError(source)
    bpy.ops.import_scene.gltf(filepath=source)
    bpy.context.view_layer.update()
    body = next((o for o in bpy.context.scene.objects if o.type == "MESH" and o.name.endswith("_Body")), None)
    if body is None:
        raise RuntimeError(label + ": body mesh not found")
    components = detect(body)
    if len(components) != 4:
        raise RuntimeError("{}: detector found {} islands, expected four; no render produced".format(label, len(components)))
    material = emission_material()
    overlay, overlay_vertices, overlay_faces = make_overlay(body, components, material)
    for obj in bpy.context.scene.objects:
        if obj.type == "ARMATURE":
            obj.hide_render = True
        if obj.type == "MESH" and obj != body and obj != overlay:
            obj.hide_render = True
    setup_render()
    os.makedirs(OUT, exist_ok=True)
    center_z = 1.68 if label == "male" else 1.62
    outputs = []
    for view_name, direction in (("front", (0, -1, 0.02)), ("side", (-1, 0, 0.02)), ("three_quarter", (-0.7, -0.7, 0.02))):
        path = os.path.join(OUT, "{}_ear_selection_{}.png".format(label, view_name))
        render_view(label, body, center_z, direction, path)
        outputs.append(os.path.relpath(path, ROOT))
    return {
        "gender": label,
        "source": os.path.relpath(source, ROOT),
        "detected_islands": [
            {k: v for k, v in c.items() if k != "indices"} for c in components
        ],
        "overlay_vertex_count": overlay_vertices,
        "overlay_face_count": overlay_faces,
        "renders": outputs,
    }

os.makedirs(OUT, exist_ok=True)
results = [run(label, source) for label, source in SOURCES.items()]
report = {
    "status": "ear_selection_diagnostic_complete",
    "purpose": "Magenta overlay shows precisely which body-mesh polygons the ear detector selects.",
    "policy": {
        "source_geometry_modified": False,
        "source_assets_exported": False,
        "mannequin_imported": False,
        "universal_animation_library_imported": False,
    },
    "characters": results,
}
report_path = os.path.join(OUT, "ear_topology_diagnostic.json")
with open(report_path, "w", encoding="utf-8") as handle:
    json.dump(report, handle, indent=2)
print(json.dumps(report, indent=2))
