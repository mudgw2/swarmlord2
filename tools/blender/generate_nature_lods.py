#!/usr/bin/env python3
"""Generate offline, material-preserving tree LODs from runtime glTF assets.

Run from repository root with:
  /usr/local/bin/blender --background --python tools/blender/generate_nature_lods.py

Original source glTF files are never modified.
"""
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "public" / "assets" / "models" / "nature"
OUTPUT = SOURCE / "lod"
TREES = ("CommonTree_1", "DeadTree_1", "TwistedTree_1")
RATIOS = {1: 0.38, 2: 0.12}


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


def import_model(path):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(path))
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not meshes:
        raise RuntimeError("No mesh objects found in " + path.name)
    return meshes


def export_lod(source, destination, ratio):
    meshes = import_model(source)
    for obj in meshes:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        modifier = obj.modifiers.new(name="NatureLOD_Decimate", type="DECIMATE")
        modifier.ratio = ratio
        modifier.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    destination.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(destination), export_format="GLB", export_apply=True,
        export_materials="EXPORT", export_texcoords=True, export_normals=True,
        export_tangents=False,
    )
    print("Created " + str(destination.relative_to(ROOT)))


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for name in TREES:
        source = SOURCE / (name + ".gltf")
        if not source.exists():
            raise FileNotFoundError(source)
        for lod, ratio in RATIOS.items():
            export_lod(source, OUTPUT / (name + "_lod" + str(lod) + ".glb"), ratio)
    print("Nature LOD generation complete.")


if __name__ == "__main__":
    main()
