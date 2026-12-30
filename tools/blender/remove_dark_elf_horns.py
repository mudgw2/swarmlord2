#!/usr/bin/env python3
"""
Remove separately modeled horn mesh objects from the two Dark Elf GLBs.

This script deliberately changes only objects whose object or mesh datablock
names explicitly contain "horn". It does not edit geometry, armatures,
weights, transforms, materials, textures, or animations on retained objects.
It refuses to export if a file has no clearly identified horn object.
"""

import argparse
import json
import os
import sys
import bpy


def reset_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.actions):
        # Leave datablocks to Blender's importer/exporter lifecycle; deleting
        # unused datablocks is unnecessary and risks stripping shared data.
        pass


def process_model(source_path, output_path):
    if not os.path.isfile(source_path):
        raise FileNotFoundError(f"Model not found: {source_path}")

    reset_scene()
    bpy.ops.import_scene.gltf(filepath=source_path)

    horn_objects = []
    retained_meshes = []
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            continue
        object_name = (obj.name or "").lower()
        mesh_name = (obj.data.name if obj.data else "").lower()
        if "horn" in object_name or "horn" in mesh_name:
            horn_objects.append({
                "object": obj.name,
                "mesh": obj.data.name if obj.data else None,
                "vertices": len(obj.data.vertices) if obj.data else 0,
                "polygons": len(obj.data.polygons) if obj.data else 0
            })
        else:
            retained_meshes.append(obj.name)

    if not horn_objects:
        raise RuntimeError(
            f"No explicitly named horn mesh found in {source_path}; "
            "nothing was changed or exported."
        )

    for obj in list(bpy.context.scene.objects):
        if obj.type == "MESH" and (
            "horn" in (obj.name or "").lower()
            or "horn" in ((obj.data.name if obj.data else "")).lower()
        ):
            bpy.data.objects.remove(obj, do_unlink=True)

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=output_path,
        export_format="GLB",
        export_animations=True,
        export_skins=True,
        export_morph=True,
        export_apply=False
    )

    return {
        "source": source_path,
        "output": output_path,
        "removed_horn_objects": horn_objects,
        "retained_mesh_objects": retained_meshes,
        "status": "exported"
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--male", required=True, help="DarkElf_Male.glb path")
    parser.add_argument("--female", required=True, help="DarkElf_Female.glb path")
    parser.add_argument("--report", required=True, help="JSON report output path")
    # Blender passes its own command-line arguments before the "--"
    # separator. Parse only the arguments intended for this script.
    blender_args = sys.argv
    if "--" in blender_args:
        blender_args = blender_args[blender_args.index("--") + 1:]
    else:
        blender_args = []

    args = parser.parse_args(blender_args)

    results = []
    for source in (args.male, args.female):
        # Export to a temporary sibling first. Replace the working copy only
        # after Blender successfully writes a non-empty GLB.
        temporary = source + ".horn-removal.tmp.glb"
        try:
            result = process_model(source, temporary)
            if not os.path.isfile(temporary) or os.path.getsize(temporary) < 1024:
                raise RuntimeError(f"Blender produced an invalid output: {temporary}")
            os.replace(temporary, source)
            result["output"] = source
            results.append(result)
        finally:
            if os.path.exists(temporary):
                os.remove(temporary)

    report = {
        "operation": "remove_separate_horn_meshes",
        "models": results,
        "source_elf_models_modified": False,
        "skeleton_or_weights_modified": False,
        "status": "success"
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
    with open(args.report, "w", encoding="utf-8") as handle:
        json.dump(report, handle, indent=2)
        handle.write("\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise
