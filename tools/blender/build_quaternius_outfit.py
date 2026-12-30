#!/usr/bin/env python3
"""Build a first Quaternius outfit test GLB on an existing SwarmLord race rig.

This is a controlled integration prototype. It preserves outfit vertex groups,
redirects outfit Armature modifiers to the base character armature, removes the
duplicate outfit armature from the exported scene, and retains the full base
body for clipping inspection. It does not rename, rebuild, or retarget bones.
"""
import argparse
import json
import sys
from pathlib import Path

import bpy


def arguments():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", required=True)
    parser.add_argument(
        "--outfit",
        default="model_samples/quaternius/Exports/glTF (Godot-Unreal)/Outfits/Male_Peasant.gltf",
    )
    parser.add_argument(
        "--output",
        default="public/assets/models/outfits/Human_Male_Peasant.glb",
    )
    parser.add_argument(
        "--report",
        default="reports/quaternius_build/Human_Male_Peasant.json",
    )
    return parser.parse_args(argv)


def import_model(path):
    if path.suffix.lower() in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(path))
    elif path.suffix.lower() == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(path), automatic_bone_orientation=False)
    else:
        raise RuntimeError("Unsupported model format: " + path.suffix)


def find_type(objects, kind):
    return [obj for obj in objects if obj.type == kind]


def hierarchy(rig):
    return sorted(
        (bone.name, bone.parent.name if bone.parent else None)
        for bone in rig.data.bones
    )


def weighted_groups(mesh):
    group_names = {group.index: group.name for group in mesh.vertex_groups}
    used = set()
    weighted_vertices = 0
    for vertex in mesh.data.vertices:
        assignments = [item for item in vertex.groups if item.weight > 0.0001]
        if assignments:
            weighted_vertices += 1
            used.update(group_names.get(item.group, "") for item in assignments)
    return sorted(name for name in used if name), weighted_vertices


def max_matrix_delta(a, b):
    return max(
        abs(a[row][col] - b[row][col])
        for row in range(4)
        for col in range(4)
    )


def main():
    args = arguments()
    base_path = Path(args.base).resolve()
    outfit_path = Path(args.outfit).resolve()
    output_path = Path(args.output).resolve()
    report_path = Path(args.report).resolve()

    for path, label in ((base_path, "Base character"), (outfit_path, "Outfit")):
        if not path.is_file():
            raise FileNotFoundError(f"{label} not found: {path}")

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)

    import_model(base_path)
    base_objects = list(bpy.context.scene.objects)
    base_rigs = find_type(base_objects, "ARMATURE")
    if len(base_rigs) != 1:
        raise RuntimeError(f"Expected one base armature; found {len(base_rigs)}")
    base_rig = base_rigs[0]
    base_meshes = find_type(base_objects, "MESH")

    import_model(outfit_path)
    outfit_objects = [obj for obj in bpy.context.scene.objects if obj not in base_objects]
    outfit_rigs = find_type(outfit_objects, "ARMATURE")
    if len(outfit_rigs) != 1:
        raise RuntimeError(f"Expected one outfit armature; found {len(outfit_rigs)}")
    outfit_rig = outfit_rigs[0]
    outfit_meshes = find_type(outfit_objects, "MESH")

    base_bones = set(base_rig.data.bones.keys())
    outfit_bones = set(outfit_rig.data.bones.keys())
    base_hierarchy = hierarchy(base_rig)
    outfit_hierarchy = hierarchy(outfit_rig)
    same_hierarchy = base_hierarchy == outfit_hierarchy
    missing_groups = set()
    records = []

    # Convert outfit world space into the base character's imported world space.
    # The base GLB is imported with a 180-degree Z rotation (X/Y reflection),
    # while the Quaternius glTF is imported with identity orientation.
    # Apply this conversion to outfit object transforms, not to bones or weights.
    outfit_to_base = base_rig.matrix_world @ outfit_rig.matrix_world.inverted()
    rig_transform_delta = max_matrix_delta(base_rig.matrix_world, outfit_rig.matrix_world)

    for mesh in outfit_meshes:
        groups, weighted_count = weighted_groups(mesh)
        missing_groups.update(set(groups) - base_bones)
        armature_modifiers = [mod for mod in mesh.modifiers if mod.type == "ARMATURE"]

        if groups and not armature_modifiers:
            raise RuntimeError(f"{mesh.name} has weighted vertices but no Armature modifier")

        for modifier in armature_modifiers:
            modifier.object = base_rig
            modifier.use_vertex_groups = True

        original_world = mesh.matrix_world.copy()
        converted_world = outfit_to_base @ original_world
        mesh.parent = base_rig
        mesh.matrix_parent_inverse = base_rig.matrix_world.inverted()
        mesh.matrix_world = converted_world

        records.append({
            "mesh": mesh.name,
            "vertices": len(mesh.data.vertices),
            "weighted_vertices": weighted_count,
            "unweighted_vertices": len(mesh.data.vertices) - weighted_count,
            "weighted_groups": groups,
            "armature_modifier_count": len(armature_modifiers),
            "armature_target": base_rig.name if armature_modifiers else None,
        })

    if missing_groups:
        raise RuntimeError(
            "Weighted outfit groups absent from base rig: "
            + ", ".join(sorted(missing_groups))
        )

    # Keep unweighted accessory meshes, but remove the duplicate outfit rig.
    bpy.data.objects.remove(outfit_rig, do_unlink=True)

    export_objects = base_meshes + outfit_meshes + [base_rig]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in export_objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = base_rig

    output_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.export_scene.gltf(
        filepath=str(output_path),
        export_format="GLB",
        use_selection=True,
        export_skins=True,
        export_animations=False,
        export_apply=False,
    )

    report = {
        "base_character": str(base_path),
        "outfit_source": str(outfit_path),
        "output": str(output_path),
        "base_armature": base_rig.name,
        "base_bone_count": len(base_bones),
        "outfit_bone_count": len(outfit_bones),
        "same_bone_names": base_bones == outfit_bones,
        "same_hierarchy": same_hierarchy,
        "base_only_bones": sorted(base_bones - outfit_bones),
        "outfit_only_bones": sorted(outfit_bones - base_bones),
        "original_armature_object_transform_delta": round(float(rig_transform_delta), 8),
        "outfit_to_base_world_conversion": [
            [round(float(outfit_to_base[row][col]), 8) for col in range(4)]
            for row in range(4)
        ],
        "outfit_meshes": records,
        "base_mesh_count": len(base_meshes),
        "total_mesh_count": len(base_meshes) + len(outfit_meshes),
        "body_geometry": "Full base body retained; clipping inspection is required.",
        "texture_note": "Missing source PNG files cannot be recreated by this build script.",
        "method": "Preserve outfit weights, convert outfit object world transforms into base-rig world space, and redirect Armature modifiers to the existing base rig; no retargeting or bone edits.",
        "validation_note": "Successful export is not proof of correct skin deformation. Inspect the generated GLB in Blender and in-game before adoption.",
    }
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print("Built:", output_path)
    print("Report:", report_path)
    print("Base bones:", len(base_bones))
    print("Outfit meshes:", len(outfit_meshes))
    print("Same bone names:", base_bones == outfit_bones)
    print("Same hierarchy:", same_hierarchy)
    print("Armature transform delta:", f"{rig_transform_delta:.8f}")


if __name__ == "__main__":
    main()
