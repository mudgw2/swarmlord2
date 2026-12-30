#!/usr/bin/env python3
"""
Inspect Quaternius Universal Base Character exports against UAL1.

This is a read-only diagnostic. It imports the Godot/Unreal glTF exports,
the existing converted FBX characters, and UAL1_Standard.glb. It does not
modify or export any source assets.

Run:
  /usr/local/bin/blender --background --python tools/blender/inspect_quaternius_rigs.py

Optional:
  /usr/local/bin/blender --background --python tools/blender/inspect_quaternius_rigs.py -- --root /path/to/swarmlord2 --output /path/to/report.json
"""

import bpy
import json
import os
import sys
from mathutils import Matrix


def arg_value(name, default):
    argv = sys.argv
    if "--" not in argv:
        return default
    args = argv[argv.index("--") + 1:]
    for index, value in enumerate(args):
        if value == name and index + 1 < len(args):
            return args[index + 1]
    return default


ROOT = os.path.abspath(arg_value(
    "--root",
    os.path.join(os.path.dirname(__file__), "..", "..")
))
OUTPUT = os.path.abspath(arg_value(
    "--output",
    os.path.join(ROOT, "reports", "quaternius_rig_comparison.json")
))

ASSETS = [
    ("Human_Male", "public/assets/models/races/Human_Male.glb"),
    ("Human_Female", "public/assets/models/races/Human_Female.glb"),
    ("Elf_Male", "public/assets/models/races/Elf_Male.glb"),
    ("Elf_Female", "public/assets/models/races/Elf_Female.glb"),
    ("Orc_Male", "public/assets/models/races/Orc_Male.glb"),
    ("Orc_Female", "public/assets/models/races/Orc_Female.glb"),
    ("UAL1_Standard", "public/assets/models/animations/UAL1_Standard.glb"),
]


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for collection in (
        bpy.data.meshes,
        bpy.data.armatures,
        bpy.data.materials,
        bpy.data.images,
        bpy.data.actions,
        bpy.data.cameras,
        bpy.data.lights,
    ):
        for block in list(collection):
            if block.users == 0:
                collection.remove(block)


def round_vector(value, digits=7):
    return [round(float(component), digits) for component in value]


def matrix_values(matrix):
    return [[round(float(matrix[row][column]), 8) for column in range(4)] for row in range(4)]


def bone_local_matrix(bone):
    if bone.parent:
        return bone.parent.matrix_local.inverted_safe() @ bone.matrix_local
    return bone.matrix_local.copy()


def inspect_asset(label, relative_path):
    path = os.path.join(ROOT, relative_path)
    result = {
        "label": label,
        "path": relative_path,
        "exists": os.path.isfile(path),
    }
    if not result["exists"]:
        result["error"] = "File not found"
        return result

    clear_scene()
    try:
        bpy.ops.import_scene.gltf(filepath=path)
    except Exception as exc:
        result["error"] = "Import failed: " + str(exc)
        return result

    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    armatures = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    result["mesh_count"] = len(meshes)
    result["armature_count"] = len(armatures)
    result["mesh_details"] = [
        {
            "name": obj.name,
            "vertices": len(obj.data.vertices),
            "polygons": len(obj.data.polygons),
            "vertex_groups": len(obj.vertex_groups),
            "materials": [material.name if material else None for material in obj.data.materials],
        }
        for obj in meshes
    ]
    result["actions"] = sorted({action.name for action in bpy.data.actions})

    if len(armatures) != 1:
        result["error"] = "Expected exactly one armature, found {}".format(len(armatures))
        result["bones"] = []
        return result

    armature = armatures[0]
    result["armature_name"] = armature.name
    result["armature_object_location"] = round_vector(armature.location)
    result["armature_object_rotation"] = round_vector(armature.rotation_euler)
    result["armature_object_scale"] = round_vector(armature.scale)
    result["bones"] = []

    for bone in armature.data.bones:
        local_matrix = bone_local_matrix(bone)
        location, rotation, scale = local_matrix.decompose()
        result["bones"].append({
            "name": bone.name,
            "parent": bone.parent.name if bone.parent else None,
            "use_deform": bool(bone.use_deform),
            "length": round(float(bone.length), 7),
            "local_translation": round_vector(location),
            "local_rotation": round_vector(rotation),
            "local_scale": round_vector(scale),
            "armature_rest_matrix": matrix_values(bone.matrix_local),
        })

    result["bone_count"] = len(result["bones"])
    result["bone_order"] = [bone["name"] for bone in result["bones"]]
    return result


def compare_to_reference(asset, reference):
    reference_bones = {bone["name"]: bone for bone in reference["bones"]}
    asset_bones = {bone["name"]: bone for bone in asset["bones"]}
    reference_order = reference["bone_order"]
    asset_order = asset["bone_order"]

    missing = [name for name in reference_order if name not in asset_bones]
    extra = [name for name in asset_order if name not in reference_bones]
    parent_mismatches = []
    local_translation_differences = []
    local_rotation_differences = []
    local_scale_differences = []
    bone_length_differences = []

    for name in reference_order:
        if name not in asset_bones:
            continue
        ref_bone = reference_bones[name]
        asset_bone = asset_bones[name]

        if ref_bone["parent"] != asset_bone["parent"]:
            parent_mismatches.append({
                "bone": name,
                "reference_parent": ref_bone["parent"],
                "asset_parent": asset_bone["parent"],
            })

        ref_translation = Matrix.Translation(ref_bone["local_translation"])
        asset_translation = Matrix.Translation(asset_bone["local_translation"])
        translation_delta = (
            sum(
                (ref_bone["local_translation"][axis] - asset_bone["local_translation"][axis]) ** 2
                for axis in range(3)
            ) ** 0.5
        )
        if translation_delta > 0.0001:
            local_translation_differences.append({
                "bone": name,
                "distance": round(translation_delta, 7),
                "reference": ref_bone["local_translation"],
                "asset": asset_bone["local_translation"],
            })

        ref_rotation = __import__("mathutils").Quaternion(ref_bone["local_rotation"])
        asset_rotation = __import__("mathutils").Quaternion(asset_bone["local_rotation"])
        angle = ref_rotation.rotation_difference(asset_rotation).angle
        if angle > 0.001:
            local_rotation_differences.append({
                "bone": name,
                "degrees": round(angle * 57.295779513, 5),
                "reference": ref_bone["local_rotation"],
                "asset": asset_bone["local_rotation"],
            })

        scale_delta = max(
            abs(ref_bone["local_scale"][axis] - asset_bone["local_scale"][axis])
            for axis in range(3)
        )
        if scale_delta > 0.0001:
            local_scale_differences.append({
                "bone": name,
                "max_component_delta": round(scale_delta, 7),
                "reference": ref_bone["local_scale"],
                "asset": asset_bone["local_scale"],
            })

        length_delta = abs(ref_bone["length"] - asset_bone["length"])
        if length_delta > 0.0001:
            bone_length_differences.append({
                "bone": name,
                "absolute_delta": round(length_delta, 7),
                "reference": ref_bone["length"],
                "asset": asset_bone["length"],
            })

    return {
        "matches_ual1_hierarchy": not missing and not extra and not parent_mismatches,
        "bone_count_matches": len(asset_order) == len(reference_order),
        "bone_order_matches": asset_order == reference_order,
        "missing_ual1_bones": missing,
        "extra_asset_bones": extra,
        "parent_mismatches": parent_mismatches,
        "local_translation_difference_count": len(local_translation_differences),
        "local_translation_differences": sorted(
            local_translation_differences, key=lambda item: item["distance"], reverse=True
        ),
        "local_rotation_difference_count": len(local_rotation_differences),
        "local_rotation_differences": sorted(
            local_rotation_differences, key=lambda item: item["degrees"], reverse=True
        ),
        "local_scale_difference_count": len(local_scale_differences),
        "local_scale_differences": sorted(
            local_scale_differences, key=lambda item: item["max_component_delta"], reverse=True
        ),
        "bone_length_difference_count": len(bone_length_differences),
        "bone_length_differences": sorted(
            bone_length_differences, key=lambda item: item["absolute_delta"], reverse=True
        ),
    }


assets = [inspect_asset(label, path) for label, path in ASSETS]
reference = next(
    (asset for asset in assets if asset["label"] == "UAL1_Standard" and asset.get("bones")),
    None,
)

report = {
    "blender_version": bpy.app.version_string,
    "purpose": "Read-only comparison of Quaternius Godot/Unreal glTF exports, FBX conversions, and UAL1.",
    "assets": assets,
    "comparisons_to_ual1": {},
}

if reference:
    for asset in assets:
        if asset["label"] == "UAL1_Standard" or not asset.get("bones"):
            continue
        report["comparisons_to_ual1"][asset["label"]] = compare_to_reference(asset, reference)

os.makedirs(os.path.dirname(OUTPUT), exist_ok=True)
with open(OUTPUT, "w", encoding="utf-8") as handle:
    json.dump(report, handle, indent=2)

print("\nQUATERNIUS RIG COMPARISON")
print("Blender: {}".format(bpy.app.version_string))
for asset in assets:
    if asset.get("error"):
        print("{}: {}".format(asset["label"], asset["error"]))
        continue
    print("{}: meshes={} armatures={} bones={} actions={}".format(
        asset["label"],
        asset.get("mesh_count", 0),
        asset.get("armature_count", 0),
        asset.get("bone_count", 0),
        len(asset.get("actions", [])),
    ))
    comparison = report["comparisons_to_ual1"].get(asset["label"])
    if comparison:
        print("  Exact UAL1 hierarchy: {}".format(comparison["matches_ual1_hierarchy"]))
        print("  Bone order matches: {}".format(comparison["bone_order_matches"]))
        print("  Local translation differences: {}".format(comparison["local_translation_difference_count"]))
        print("  Local rotation differences: {}".format(comparison["local_rotation_difference_count"]))
        print("  Local scale differences: {}".format(comparison["local_scale_difference_count"]))
        print("  Bone length differences: {}".format(comparison["bone_length_difference_count"]))
        print("  Largest local rotation differences: {}".format(
            comparison["local_rotation_differences"][:5]
        ))

print("Full report: {}".format(OUTPUT))
