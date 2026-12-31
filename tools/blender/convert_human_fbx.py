#!/usr/bin/env python3
"""
Convert the staged SwarmLord II human FBX characters to GLB for inspection.

Run from the repository root:
  blender --background --python tools/blender/convert_human_fbx.py

Optional:
  blender --background --python tools/blender/convert_human_fbx.py -- --source model_samples/source_fbx --output public/assets/models/races

The source FBX files are never modified. Place source files in model_samples/source_fbx
for staging. Outputs are written to the public race-model directory for validation.
"""

import argparse
import os
import sys
from pathlib import Path

import bpy


def parse_arguments():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    parser = argparse.ArgumentParser(description="Convert SwarmLord II human FBX models to GLB.")
    parser.add_argument("--source", default="model_samples/source_fbx", help="Directory containing staged source FBX files.")
    parser.add_argument("--output", default="public/assets/models/races", help="Directory for converted GLB files.")
    return parser.parse_args(argv)


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images, bpy.data.actions):
        for datablock in list(datablocks):
            if datablock.users == 0:
                datablocks.remove(datablock)


def convert_one(source_path: Path, output_path: Path):
    clear_scene()

    bpy.ops.import_scene.fbx(
        filepath=str(source_path),
        use_image_search=True,
        automatic_bone_orientation=False,
        force_connect_children=False
    )

    imported = list(bpy.context.scene.objects)
    if not imported:
        raise RuntimeError("FBX import produced no objects.")

    mesh_objects = [obj for obj in imported if obj.type == "MESH"]
    armatures = [obj for obj in imported if obj.type == "ARMATURE"]
    if not mesh_objects:
        raise RuntimeError("FBX contains no mesh objects.")

    # Pack image resources into the GLB so the converted character is portable.
    for image in bpy.data.images:
        if image.source == "FILE":
            try:
                image.pack()
            except Exception as exc:
                print("WARNING: Could not pack image {}: {}".format(image.name, exc))

    bpy.ops.object.select_all(action="DESELECT")
    for obj in imported:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = armatures[0] if armatures else mesh_objects[0]

    output_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(output_path),
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_animations=True,
        export_skins=True,
        export_morph=True,
        export_yup=True
    )

    print(
        "CONVERTED {} -> {} | meshes={} armatures={} actions={} images={}".format(
            source_path.name,
            output_path,
            len(mesh_objects),
            len(armatures),
            len(bpy.data.actions),
            len([image for image in bpy.data.images if image.source == "FILE"])
        )
    )


def main():
    args = parse_arguments()
    root = Path.cwd()
    source_dir = (root / args.source).resolve()
    output_dir = (root / args.output).resolve()

    jobs = [
        ("Superhero_Male_FullBody.fbx", "Human_Male.glb"),
        ("Superhero_Female_FullBody.fbx", "Human_Female.glb")
    ]

    converted = 0
    failures = []
    for source_name, output_name in jobs:
        source_path = source_dir / source_name
        output_path = output_dir / output_name
        if not source_path.is_file():
            failures.append("{} is missing".format(source_path))
            print("SKIPPED: {}".format(failures[-1]))
            continue
        try:
            convert_one(source_path, output_path)
            converted += 1
        except Exception as exc:
            failures.append("{}: {}".format(source_name, exc))
            print("ERROR converting {}: {}".format(source_name, exc))

    print("FBX conversion complete: {} converted, {} errors.".format(converted, len(failures)))
    if failures:
        for failure in failures:
            print(" - {}".format(failure))
        raise SystemExit(1)


if __name__ == "__main__":
    main()
