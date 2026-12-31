#!/usr/bin/env python3
"""Audit SwarmLord race/gender rigs and the current Peasant outfit asset.

This tool imports only the eight playable race models and the outfit GLB.
It does not import or use any animation-library character or mannequin.
It is read-only with respect to source assets and writes one JSON report.
"""
import argparse
import json
import math
import os
import sys
from pathlib import Path

import bpy
from mathutils import Vector

RACE_ASSETS = {
    "Human_Male": "public/assets/models/races/Human_Male.glb",
    "Human_Female": "public/assets/models/races/Human_Female.glb",
    "Elf_Male": "public/assets/models/races/Elf_Male.glb",
    "Elf_Female": "public/assets/models/races/Elf_Female.glb",
    "DarkElf_Male": "public/assets/models/races/DarkElf_Male.glb",
    "DarkElf_Female": "public/assets/models/races/DarkElf_Female.glb",
    "Orc_Male": "public/assets/models/races/Orc_Male.glb",
    "Orc_Female": "public/assets/models/races/Orc_Female.glb",
}
OUTFIT_ASSET = "public/assets/models/outfits/Human_Male_Peasant_TEST.glb"


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True)
    parser.add_argument(
        "--output",
        default="reports/character_gear_audit/character_gear_audit.json",
    )
    return parser.parse_args(argv)


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for collection in (
        bpy.data.meshes,
        bpy.data.armatures,
        bpy.data.materials,
        bpy.data.images,
        bpy.data.actions,
    ):
        for block in list(collection):
            if block.users == 0:
                collection.remove(block)


def matrix_values(matrix):
    return [[round(float(matrix[row][col]), 8) for col in range(4)] for row in range(4)]


def bone_records(rig):
    records = []
    for bone in rig.data.bones:
        records.append({
            "name": bone.name,
            "parent": bone.parent.name if bone.parent else None,
            "use_deform": bool(bone.use_deform),
            "matrix_local": matrix_values(bone.matrix_local),
            "head_local": [round(float(v), 6) for v in bone.head_local],
            "tail_local": [round(float(v), 6) for v in bone.tail_local],
        })
    return records


def mesh_records(meshes):
    records = []
    for obj in meshes:
        group_names = {group.index: group.name for group in obj.vertex_groups}
        weighted_vertices = 0
        unweighted_vertices = 0
        used_groups = set()
        for vertex in obj.data.vertices:
            assignments = [item for item in vertex.groups if item.weight > 0.0001]
            if assignments:
                weighted_vertices += 1
                used_groups.update(
                    group_names.get(item.group, "") for item in assignments
                )
            else:
                unweighted_vertices += 1

        modifiers = []
        for modifier in obj.modifiers:
            if modifier.type == "ARMATURE":
                modifiers.append({
                    "type": modifier.type,
                    "target": modifier.object.name if modifier.object else None,
                    "use_vertex_groups": bool(modifier.use_vertex_groups),
                    "use_bone_envelopes": bool(modifier.use_bone_envelopes),
                })

        records.append({
            "name": obj.name,
            "vertices": len(obj.data.vertices),
            "polygons": len(obj.data.polygons),
            "materials": [material.name if material else None for material in obj.data.materials],
            "vertex_group_count": len(obj.vertex_groups),
            "weighted_vertices": weighted_vertices,
            "unweighted_vertices": unweighted_vertices,
            "weighted_groups": sorted(name for name in used_groups if name),
            "armature_modifiers": modifiers,
            "world_matrix": matrix_values(obj.matrix_world),
        })
    return records


def bounds_for(meshes):
    points = []
    for obj in meshes:
        for corner in obj.bound_box:
            points.append(obj.matrix_world @ Vector(corner))
    if not points:
        return None
    minimum = [min(point[i] for point in points) for i in range(3)]
    maximum = [max(point[i] for point in points) for i in range(3)]
    return {
        "min": [round(float(v), 6) for v in minimum],
        "max": [round(float(v), 6) for v in maximum],
        "dimensions": [round(float(maximum[i] - minimum[i]), 6) for i in range(3)],
    }


def inspect_asset(root, label, relative_path):
    path = root / relative_path
    result = {
        "label": label,
        "path": relative_path,
        "exists": path.is_file(),
        "file_size_bytes": path.stat().st_size if path.is_file() else None,
    }
    if not path.is_file():
        result["error"] = "File not found"
        return result

    clear_scene()
    try:
        bpy.ops.import_scene.gltf(filepath=str(path))
        bpy.context.view_layer.update()
    except Exception as exc:
        result["error"] = "Import failed: " + str(exc)
        return result

    objects = list(bpy.context.scene.objects)
    meshes = [obj for obj in objects if obj.type == "MESH"]
    rigs = [obj for obj in objects if obj.type == "ARMATURE"]
    result["mesh_count"] = len(meshes)
    result["armature_count"] = len(rigs)
    result["meshes"] = mesh_records(meshes)
    result["bounds"] = bounds_for(meshes)
    result["materials"] = sorted({
        material.name
        for mesh in meshes
        for material in mesh.data.materials
        if material
    })

    if len(rigs) == 1:
        rig = rigs[0]
        result["rig"] = {
            "name": rig.name,
            "bone_count": len(rig.data.bones),
            "world_matrix": matrix_values(rig.matrix_world),
            "scale": [round(float(v), 8) for v in rig.scale],
            "bones": bone_records(rig),
        }
    elif not rigs:
        result["rig"] = None
        result["warning"] = "No armature found"
    else:
        result["rig"] = {
            "warning": "Multiple armatures found; no single rig selected",
            "armatures": [
                {"name": rig.name, "bone_count": len(rig.data.bones)}
                for rig in rigs
            ],
        }
    return result


def compare_rigs(reference, candidate):
    ref_rig = reference.get("rig")
    candidate_rig = candidate.get("rig")
    if not isinstance(ref_rig, dict) or not isinstance(candidate_rig, dict):
        return {"comparable": False, "reason": "One or both assets do not have exactly one armature"}

    ref_bones = ref_rig.get("bones", [])
    candidate_bones = candidate_rig.get("bones", [])
    ref_by_name = {bone["name"]: bone for bone in ref_bones}
    candidate_by_name = {bone["name"]: bone for bone in candidate_bones}
    ref_signature = [(bone["name"], bone["parent"]) for bone in ref_bones]
    candidate_signature = [(bone["name"], bone["parent"]) for bone in candidate_bones]
    common = sorted(set(ref_by_name) & set(candidate_by_name))
    matrix_deltas = []
    rotation_deltas = []

    for name in common:
        left = ref_by_name[name]["matrix_local"]
        right = candidate_by_name[name]["matrix_local"]
        delta = max(
            abs(left[row][col] - right[row][col])
            for row in range(4) for col in range(4)
        )
        if delta > 0.0001:
            matrix_deltas.append({"bone": name, "max_matrix_delta": round(delta, 7)})

        # Rotation delta is useful alongside matrix translation/scale differences.
        from mathutils import Matrix
        left_rotation = Matrix(left).to_3x3().normalized().to_quaternion()
        right_rotation = Matrix(right).to_3x3().normalized().to_quaternion()
        angle = left_rotation.rotation_difference(right_rotation).angle
        if angle > 0.001:
            rotation_deltas.append({
                "bone": name,
                "rotation_difference_degrees": round(math.degrees(angle), 5),
            })

    return {
        "comparable": True,
        "same_bone_count": len(ref_bones) == len(candidate_bones),
        "same_bone_names": set(ref_by_name) == set(candidate_by_name),
        "same_order_and_hierarchy": ref_signature == candidate_signature,
        "reference_only_bones": sorted(set(ref_by_name) - set(candidate_by_name)),
        "candidate_only_bones": sorted(set(candidate_by_name) - set(ref_by_name)),
        "parent_mismatches": [
            {
                "bone": name,
                "reference_parent": ref_by_name[name]["parent"],
                "candidate_parent": candidate_by_name[name]["parent"],
            }
            for name in common
            if ref_by_name[name]["parent"] != candidate_by_name[name]["parent"]
        ],
        "common_bone_rest_matrix_difference_count": len(matrix_deltas),
        "common_bone_rest_matrix_differences": matrix_deltas,
        "common_bone_rest_rotation_difference_count": len(rotation_deltas),
        "common_bone_rest_rotation_differences": rotation_deltas,
    }


def main():
    args = parse_args()
    root = Path(args.root).resolve()
    output = Path(args.output)
    if not output.is_absolute():
        output = root / output

    assets = {}
    for label, relative_path in RACE_ASSETS.items():
        assets[label] = inspect_asset(root, label, relative_path)
    outfit = inspect_asset(root, "Human_Male_Peasant_TEST", OUTFIT_ASSET)

    reference = assets.get("Human_Male")
    comparisons = {}
    if reference:
        comparisons["race_models_against_Human_Male"] = {
            label: compare_rigs(reference, asset)
            for label, asset in assets.items()
            if label != "Human_Male"
        }

    comparisons["outfit_rig_against_each_race"] = {
        label: compare_rigs(asset, outfit)
        for label, asset in assets.items()
    }

    report = {
        "blender_version": bpy.app.version_string,
        "scope": "Eight playable race/gender models and the current Peasant outfit GLB only.",
        "animation_library_or_mannequin_imported": False,
        "source_assets_modified": False,
        "race_models": assets,
        "outfit": outfit,
        "rig_comparisons": comparisons,
        "notes": [
            "Matching bone names and hierarchy do not prove garment fit.",
            "Rest-pose matrix differences are reported for shared bone names.",
            "Bounds are mesh object bounds and are not a substitute for surface-intersection testing.",
            "This audit does not edit, refit, reweight, or export any asset.",
        ],
    }

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print("\nSWARMLORD CHARACTER / GEAR AUDIT")
    print("Blender:", bpy.app.version_string)
    for label, asset in assets.items():
        rig = asset.get("rig") or {}
        print("{}: exists={} meshes={} armatures={} bones={} bounds={}".format(
            label,
            asset.get("exists"),
            asset.get("mesh_count", 0),
            asset.get("armature_count", 0),
            rig.get("bone_count", "n/a"),
            asset.get("bounds"),
        ))
    print("Outfit: exists={} meshes={} armatures={} bones={}".format(
        outfit.get("exists"),
        outfit.get("mesh_count", 0),
        outfit.get("armature_count", 0),
        (outfit.get("rig") or {}).get("bone_count", "n/a"),
    ))
    print("Report:", output)


if __name__ == "__main__":
    main()
