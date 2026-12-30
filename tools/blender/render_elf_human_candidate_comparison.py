import bpy
import os
import sys
from mathutils import Vector

"""
Render source Elf and generated Elf-based Human candidate side by side.
Diagnostic only: does not modify or export any character asset.
No mannequin or Universal Animation Library is imported.
"""

def arg_value(name, default):
    if "--" not in sys.argv:
        return default
    args = sys.argv[sys.argv.index("--") + 1:]
    for i, value in enumerate(args):
        if value == name and i + 1 < len(args):
            return args[i + 1]
    return default

ROOT = os.path.abspath(arg_value(
    "--root", os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
))
OUT = os.path.abspath(arg_value(
    "--output-dir",
    os.path.join(ROOT, "reports", "character_humanization", "source_candidate_comparison")
))
RACES = os.path.join(ROOT, "public", "assets", "models", "races")
CASES = {
    "male": ("Elf_Male.glb", "Human_Male_ElfBased_TEST.glb", 1.685),
    "female": ("Elf_Female.glb", "Human_Female_ElfBased_TEST.glb", 1.609),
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

def import_character(path, label, x_offset):
    if not os.path.isfile(path):
        raise FileNotFoundError(path)
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    imported = [obj for obj in bpy.context.scene.objects if obj not in before]
    body = next((obj for obj in imported if obj.type == "MESH" and obj.name.endswith("_Body")), None)
    if body is None:
        raise RuntimeError("Body mesh missing from " + path)
    for obj in imported:
        if obj.type == "ARMATURE":
            obj.hide_render = True
        elif obj.type == "MESH" and obj != body:
            obj.hide_render = True
        elif obj.type == "MESH":
            obj.hide_render = False
    body.matrix_world = body.matrix_world.copy()
    body.matrix_world.translation.x += x_offset
    body.name = label + "_BODY_COMPARISON"
    return body

def add_label(text, location):
    curve = bpy.data.curves.new("Label_" + text, type="FONT")
    curve.body = text
    curve.size = 0.075
    curve.extrude = 0.0
    obj = bpy.data.objects.new("Label_" + text, curve)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (1.5708, 0.0, 0.0)
    return obj

def setup_render(center_z, filepath):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1800
    scene.render.resolution_y = 1100
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "Medium High Contrast"
    scene.world.color = (0.035, 0.035, 0.035)

    light_data = bpy.data.lights.new("Comparison_Key", "AREA")
    light = bpy.data.objects.new("Comparison_Key", light_data)
    bpy.context.collection.objects.link(light)
    light.location = (0.0, -2.4, center_z + 0.8)
    light_data.energy = 850
    light_data.shape = "DISK"
    light_data.size = 2.5

    camera_data = bpy.data.cameras.new("Comparison_Camera")
    camera = bpy.data.objects.new("Comparison_Camera", camera_data)
    bpy.context.collection.objects.link(camera)
    target = Vector((0.0, 0.0, center_z))
    direction = Vector((0.42, -3.0, 0.025))
    camera.location = target + direction.normalized() * 3.2
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 1.18
    scene.camera = camera
    scene.render.filepath = filepath

def run(gender, source_name, candidate_name, center_z):
    clear_scene()
    source_path = os.path.join(RACES, source_name)
    candidate_path = os.path.join(RACES, candidate_name)
    import_character(source_path, "SOURCE_ELF", -0.34)
    import_character(candidate_path, "HUMAN_CANDIDATE", 0.34)
    add_label("SOURCE ELF", (-0.61, -0.08, center_z - 0.22))
    add_label("HUMAN CANDIDATE", (0.10, -0.08, center_z - 0.22))
    os.makedirs(OUT, exist_ok=True)
    output = os.path.join(OUT, gender + "_source_vs_candidate.png")
    setup_render(center_z, output)
    bpy.ops.render.render(write_still=True)
    print("Rendered " + output)

for gender, (source, candidate, z) in CASES.items():
    run(gender, source, candidate, z)

print("SOURCE/CANDIDATE COMPARISON COMPLETE")
