#!/usr/bin/env python3
"""Read-only world-space rig and outfit compatibility audit for SwarmLord II.

Imports only the eight playable race models and the current Peasant outfit.
Never imports the Universal Animation Library or any mannequin. Source GLBs
are not modified; only the JSON report is written.
"""
import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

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
EPSILON = 0.0001


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True)
    parser.add_argument("--output", default="reports/character_gear_audit/character_gear_audit.json")
    return parser.parse_args(argv)


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for collection in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials,
                       bpy.data.images, bpy.data.actions):
        for block in list(collection):
            if block.users == 0:
                collection.remove(block)


def vector_values(value):
    return [round(float(v), 6) for v in value]


def matrix_values(matrix):
    return [[round(float(matrix[r][c]), 8) for c in range(4)] for r in range(4)]


def bone_records(rig):
    records = []
    for bone in rig.data.bones:
        world_matrix = rig.matrix_world @ bone.matrix_local
        head_world = rig.matrix_world @ bone.head_local
        tail_world = rig.matrix_world @ bone.tail_local
        records.append({
            "name": bone.name,
            "parent": bone.parent.name if bone.parent else None,
            "use_deform": bool(bone.use_deform),
            "length_local": round(float(bone.length), 7),
            "matrix_local": matrix_values(bone.matrix_local),
            "matrix_world": matrix_values(world_matrix),
            "head_local": vector_values(bone.head_local),
            "tail_local": vector_values(bone.tail_local),
            "head_world": vector_values(head_world),
            "tail_world": vector_values(tail_world),
            "length_world": round(float((tail_world - head_world).length), 7),
        })
    return records


def mesh_records(meshes):
    records = []
    for obj in meshes:
        group_names = {group.index: group.name for group in obj.vertex_groups}
        weighted = 0
        unweighted = 0
        used_groups = set()
        for vertex in obj.data.vertices:
            assignments = [item for item in vertex.groups if item.weight > EPSILON]
            if assignments:
                weighted += 1
                used_groups.update(group_names.get(item.group, "") for item in assignments)
            else:
                unweighted += 1
        armature_modifiers = [{
            "target": mod.object.name if mod.object else None,
            "use_vertex_groups": bool(mod.use_vertex_groups),
            "use_bone_envelopes": bool(mod.use_bone_envelopes),
        } for mod in obj.modifiers if mod.type == "ARMATURE"]
        records.append({
            "name": obj.name,
            "vertices": len(obj.data.vertices),
            "polygons": len(obj.data.polygons),
            "materials": [mat.name if mat else None for mat in obj.data.materials],
            "vertex_group_count": len(obj.vertex_groups),
            "weighted_vertices": weighted,
            "unweighted_vertices": unweighted,
            "weighted_groups": sorted(name for name in used_groups if name),
            "armature_modifiers": armature_modifiers,
            "world_matrix": matrix_values(obj.matrix_world),
        })
    return records


def bounds_for(meshes):
    points = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
    if not points:
        return None
    minimum = [min(point[i] for point in points) for i in range(3)]
    maximum = [max(point[i] for point in points) for i in range(3)]
    return {
        "min": vector_values(minimum),
        "max": vector_values(maximum),
        "dimensions": vector_values([maximum[i] - minimum[i] for i in range(3)]),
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
    result["materials"] = sorted({mat.name for obj in meshes for mat in obj.data.materials if mat})

    if len(rigs) == 1:
        rig = rigs[0]
        result["rig"] = {
            "name": rig.name,
            "bone_count": len(rig.data.bones),
            "world_matrix": matrix_values(rig.matrix_world),
            "scale": vector_values(rig.scale),
            "bones": bone_records(rig),
        }
    else:
        result["rig"] = None
        result["warning"] = ("No armature found" if not rigs else
                             "Multiple armatures found; rig comparison skipped")
    return result


def quaternion_angle_degrees(left_matrix, right_matrix):
    left = Matrix(left_matrix).to_3x3().normalized().to_quaternion()
    right = Matrix(right_matrix).to_3x3().normalized().to_quaternion()
    # Quaternion.rotation_difference returns the shortest angular separation,
    # so equivalent rotations near 0/360 degrees are reported near zero.
    return math.degrees(left.rotation_difference(right).angle)


def compare_rigs(reference, candidate):
    rr = reference.get("rig")
    cr = candidate.get("rig")
    if not isinstance(rr, dict) or not isinstance(cr, dict):
        return {"comparable": False, "reason": "One or both assets lack exactly one armature"}

    rb = {bone["name"]: bone for bone in rr["bones"]}
    cb = {bone["name"]: bone for bone in cr["bones"]}
    common = sorted(set(rb) & set(cb))
    parent_mismatches = [
        {"bone": n, "reference_parent": rb[n]["parent"], "candidate_parent": cb[n]["parent"]}
        for n in common if rb[n]["parent"] != cb[n]["parent"]
    ]

    local = []
    world = []
    max_local_head = 0.0
    max_world_head = 0.0
    max_local_tail = 0.0
    max_world_tail = 0.0
    max_local_angle = 0.0
    max_world_angle = 0.0
    max_length_delta = 0.0

    for name in common:
        a, b = rb[name], cb[name]
        local_head = (Vector(a["head_local"]) - Vector(b["head_local"])).length
        world_head = (Vector(a["head_world"]) - Vector(b["head_world"])).length
        local_tail = (Vector(a["tail_local"]) - Vector(b["tail_local"])).length
        world_tail = (Vector(a["tail_world"]) - Vector(b["tail_world"])).length
        local_angle = quaternion_angle_degrees(a["matrix_local"], b["matrix_local"])
        world_angle = quaternion_angle_degrees(a["matrix_world"], b["matrix_world"])
        length_delta = abs(a["length_world"] - b["length_world"])
        max_local_head = max(max_local_head, local_head)
        max_world_head = max(max_world_head, world_head)
        max_local_tail = max(max_local_tail, local_tail)
        max_world_tail = max(max_world_tail, world_tail)
        max_local_angle = max(max_local_angle, local_angle)
        max_world_angle = max(max_world_angle, world_angle)
        max_length_delta = max(max_length_delta, length_delta)

        if max(local_head, local_tail, local_angle) > EPSILON:
            local.append({
                "bone": name,
                "head_offset": round(local_head, 7),
                "tail_offset": round(local_tail, 7),
                "rotation_delta_degrees": round(local_angle, 5),
                "reference_length": a["length_local"],
                "candidate_length": b["length_local"],
            })
        if max(world_head, world_tail, world_angle, length_delta) > EPSILON:
            world.append({
                "bone": name,
                "head_offset": round(world_head, 7),
                "tail_offset": round(world_tail, 7),
                "rotation_delta_degrees": round(world_angle, 5),
                "length_delta": round(length_delta, 7),
            })

    ref_names = set(rb)
    cand_names = set(cb)
    return {
        "comparable": True,
        "same_bone_count": len(rb) == len(cb),
        "same_bone_names": ref_names == cand_names,
        "same_parent_hierarchy": not parent_mismatches,
        "bone_order_matches": [b["name"] for b in rr["bones"]] == [b["name"] for b in cr["bones"]],
        "parent_mismatches": parent_mismatches,
        "reference_only_bones": sorted(ref_names - cand_names),
        "candidate_only_bones": sorted(cand_names - ref_names),
        "max_local_head_offset": round(max_local_head, 7),
        "max_local_tail_offset": round(max_local_tail, 7),
        "max_local_rotation_delta_degrees": round(max_local_angle, 5),
        "max_world_head_offset": round(max_world_head, 7),
        "max_world_tail_offset": round(max_world_tail, 7),
        "max_world_rotation_delta_degrees": round(max_world_angle, 5),
        "max_world_bone_length_delta": round(max_length_delta, 7),
        "local_bone_differences": local,
        "world_bone_differences": world,
        "interpretation_hint": (
            "Local values compare rig-space bone data. World values include each armature "
            "object transform. A large local difference that collapses in world space indicates "
            "object-coordinate conversion; persistent world differences indicate actual pose "
            "or placement differences."
        ),
    }


def main():
    args = parse_args()
    root = Path(args.root).resolve()
    output = Path(args.output)
    if not output.is_absolute():
        output = root / output

    assets = {label: inspect_asset(root, label, rel) for label, rel in RACE_ASSETS.items()}
    outfit = inspect_asset(root, "Human_Male_Peasant_TEST", OUTFIT_ASSET)

    gender_baselines = {"male": "Human_Male", "female": "Human_Female"}
    matched_gender = {}
    for gender, baseline in gender_baselines.items():
        matched_gender[gender] = {
            label: compare_rigs(assets[baseline], asset)
            for label, asset in assets.items()
            if label != baseline and label.endswith("_" + gender.capitalize())
        }

    outfit_comparisons = {
        label: compare_rigs(asset, outfit) for label, asset in assets.items()
    }
    pairwise = {}
    labels = list(assets)
    for index, left in enumerate(labels):
        for right in labels[index + 1:]:
            pairwise[left + "__vs__" + right] = compare_rigs(assets[left], assets[right])

    report = {
        "blender_version": bpy.app.version_string,
        "scope": "Eight playable race/gender GLBs and current Peasant outfit GLB only.",
        "animation_library_or_mannequin_imported": False,
        "source_assets_modified": False,
        "race_models": assets,
        "outfit": outfit,
        "comparisons": {
            "gender_matched_against_human_baseline": matched_gender,
            "outfit_against_each_race": outfit_comparisons,
            "all_pairwise_race_comparisons": pairwise,
        },
        "notes": [
            "Quaternion angle deltas use shortest angular separation; 357-360 degree wraparound is not treated as a large difference.",
            "Local bone values exclude the armature object transform; world values include it.",
            "Matching skeleton structure does not prove garment surface fit or absence of intersections.",
            "No mesh geometry, weights, materials, armatures, or source GLBs are modified.",
        ],
    }

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print("\nSWARMLORD WORLD-SPACE CHARACTER / GEAR AUDIT")
    print("Blender:", bpy.app.version_string)
    for label, asset in assets.items():
        rig = asset.get("rig") or {}
        print("{}: exists={} meshes={} armatures={} bones={}".format(
            label, asset.get("exists"), asset.get("mesh_count", 0),
            asset.get("armature_count", 0), rig.get("bone_count", "n/a")))
    print("Outfit: exists={} meshes={} armatures={} bones={}".format(
        outfit.get("exists"), outfit.get("mesh_count", 0), outfit.get("armature_count", 0),
        (outfit.get("rig") or {}).get("bone_count", "n/a")))
    print("Report:", output)


if __name__ == "__main__":
    main()
