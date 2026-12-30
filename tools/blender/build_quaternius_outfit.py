#!/usr/bin/env python3
"""Build a controlled Quaternius outfit test GLB on an existing SwarmLord rig.

The SwarmLord race model remains authoritative. Outfit vertex groups and mesh
geometry are preserved; only the outfit object's coordinate-space transform
and Armature modifier target are changed so the clothing is driven by the
existing SwarmLord armature. No mannequin, animation library, retargeting,
bone edits, weight edits, or geometry edits are used.

Known unweighted Icosphere helper objects are excluded from the export. Any
other unweighted outfit mesh causes the build to stop for manual inspection.
"""
import argparse
import json
import sys
from pathlib import Path

import bpy


DEFAULT_OUTFIT = (
    "model_samples/quaternius/Modular Character Outfits - Fantasy[Standard]/"
    "Modular Character Outfits - Fantasy[Standard]/"
    "Exports/glTF (Godot-Unreal)/Outfits/Male_Peasant.gltf"
)


def arguments():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", required=True)
    parser.add_argument("--outfit", default=DEFAULT_OUTFIT)
    parser.add_argument(
        "--output",
        default="public/assets/models/outfits/Human_Male_Peasant_TEST.glb",
    )
    parser.add_argument(
        "--report",
        default="reports/quaternius_build/Human_Male_Peasant_TEST.json",
    )
    return parser.parse_args(argv)


def import_model(path):
    suffix = path.suffix.lower()
    if suffix in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(path))
    elif suffix == ".fbx":
        bpy.ops.import_scene.fbx(
            filepath=str(path),
            automatic_bone_orientation=False,
        )
    else:
        raise RuntimeError("Unsupported model format: " + suffix)


def find_type(objects, kind):
    return [obj for obj in objects if obj.type == kind]


def hierarchy(rig):
    return sorted(
        (bone.name, bone.parent.name if bone.parent else None)
        for bone in rig.data.bones
    )


def mesh_weight_report(mesh):
    group_names = {group.index: group.name for group in mesh.vertex_groups}
    used_groups = set()
    weighted_vertices = 0
    for vertex in mesh.data.vertices:
        assignments = [
            item for item in vertex.groups if item.weight > 0.0001
        ]
        if assignments:
            weighted_vertices += 1
            used_groups.update(
                group_names.get(item.group, "") for item in assignments
            )
    return {
        "vertices": len(mesh.data.vertices),
        "weighted_vertices": weighted_vertices,
        "unweighted_vertices": len(mesh.data.vertices) - weighted_vertices,
        "weighted_groups": sorted(name for name in used_groups if name),
    }


def matrix_rows(matrix):
    return [
        [round(float(matrix[row][col]), 8) for col in range(4)]
        for row in range(4)
    ]


def is_known_icosphere_helper(mesh, weight_report):
    return (
        mesh.type == "MESH"
        and weight_report["weighted_vertices"] == 0
        and mesh.name.lower().startswith("icosphere")
    )


def main():
    args = arguments()
    base_path = Path(args.base).resolve()
    outfit_path = Path(args.outfit).resolve()
    output_path = Path(args.output).resolve()
    report_path = Path(args.report).resolve()

    for path, label in (
        (base_path, "Base character"),
        (outfit_path, "Outfit"),
    ):
        if not path.is_file():
            raise FileNotFoundError(f"{label} not found: {path}")

    # Start from a clean scene; only the two explicitly supplied assets enter.
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)

    import_model(base_path)
    base_objects = list(bpy.context.scene.objects)
    base_rigs = find_type(base_objects, "ARMATURE")
    if len(base_rigs) != 1:
        raise RuntimeError(
            f"Expected exactly one base armature; found {len(base_rigs)}"
        )
    base_rig = base_rigs[0]
    base_meshes = find_type(base_objects, "MESH")
    if not base_meshes:
        raise RuntimeError("Base character import contains no meshes")

    import_model(outfit_path)
    outfit_objects = [
        obj for obj in bpy.context.scene.objects if obj not in base_objects
    ]
    outfit_rigs = find_type(outfit_objects, "ARMATURE")
    if len(outfit_rigs) != 1:
        raise RuntimeError(
            f"Expected exactly one outfit armature; found {len(outfit_rigs)}"
        )
    outfit_rig = outfit_rigs[0]
    outfit_meshes = find_type(outfit_objects, "MESH")
    if not outfit_meshes:
        raise RuntimeError("Outfit import contains no meshes")

    base_bones = set(base_rig.data.bones.keys())
    outfit_bones = set(outfit_rig.data.bones.keys())
    base_hierarchy = hierarchy(base_rig)
    outfit_hierarchy = hierarchy(outfit_rig)

    # Same names alone are insufficient: parent relationships must also match.
    if base_bones != outfit_bones:
        raise RuntimeError(
            "Bone names differ. Base-only: "
            + ", ".join(sorted(base_bones - outfit_bones))
            + "; outfit-only: "
            + ", ".join(sorted(outfit_bones - base_bones))
        )
    if base_hierarchy != outfit_hierarchy:
        raise RuntimeError(
            "Bone hierarchy differs; refusing to attach clothing to this rig."
        )

    # Convert the outfit's imported world space into the base rig's world
    # space. This accounts for the base GLB's 180-degree Z object rotation
    # without rotating, scaling, or editing any bones or mesh vertex data.
    if abs(base_rig.matrix_world.determinant()) < 1e-8:
        raise RuntimeError("Base armature has a non-invertible world transform")
    if abs(outfit_rig.matrix_world.determinant()) < 1e-8:
        raise RuntimeError("Outfit armature has a non-invertible world transform")

    outfit_to_base = (
        base_rig.matrix_world @ outfit_rig.matrix_world.inverted()
    )

    missing_groups = set()
    outfit_records = []
    excluded_helpers = []
    retained_outfit_meshes = []

    for mesh in outfit_meshes:
        weights = mesh_weight_report(mesh)

        if is_known_icosphere_helper(mesh, weights):
            excluded_helpers.append({
                "mesh": mesh.name,
                **weights,
                "reason": "Unweighted Icosphere helper; excluded from character export.",
            })
            continue

        if weights["unweighted_vertices"] > 0:
            raise RuntimeError(
                f"{mesh.name} contains "
                f"{weights['unweighted_vertices']} unweighted vertices. "
                "Only the known unweighted Icosphere helper is automatically "
                "excluded; inspect this mesh before proceeding."
            )

        armature_modifiers = [
            modifier for modifier in mesh.modifiers
            if modifier.type == "ARMATURE"
        ]
        if not armature_modifiers:
            raise RuntimeError(
                f"{mesh.name} has weighted vertices but no Armature modifier"
            )

        missing_groups.update(set(weights["weighted_groups"]) - base_bones)

        original_world = mesh.matrix_world.copy()
        converted_world = outfit_to_base @ original_world

        # Preserve the evaluated world placement while making the existing
        # SwarmLord rig the mesh parent and Armature modifier target.
        mesh.parent = base_rig
        mesh.matrix_parent_inverse = base_rig.matrix_world.inverted()
        mesh.matrix_world = converted_world

        for modifier in armature_modifiers:
            modifier.object = base_rig
            modifier.use_vertex_groups = True

        retained_outfit_meshes.append(mesh)
        outfit_records.append({
            "mesh": mesh.name,
            **weights,
            "armature_modifier_count": len(armature_modifiers),
            "armature_target": base_rig.name,
            "vertex_groups_changed": False,
            "vertex_coordinates_changed": False,
        })

    if missing_groups:
        raise RuntimeError(
            "Weighted outfit groups absent from base rig: "
            + ", ".join(sorted(missing_groups))
        )
    if not retained_outfit_meshes:
        raise RuntimeError("No weighted outfit meshes remain for export")

    # Remove only the duplicate Quaternius armature. The SwarmLord armature
    # remains the sole skeleton in the exported character.
    bpy.data.objects.remove(outfit_rig, do_unlink=True)

    # The base import may also contain an unweighted Icosphere helper. Exclude
    # that helper from this test export without changing the source GLB.
    excluded_base_helpers = []
    retained_base_meshes = []
    for mesh in base_meshes:
        weights = mesh_weight_report(mesh)
        if is_known_icosphere_helper(mesh, weights):
            excluded_base_helpers.append({
                "mesh": mesh.name,
                **weights,
                "reason": "Unweighted Icosphere helper; excluded from character export.",
            })
        else:
            retained_base_meshes.append(mesh)

    if not retained_base_meshes:
        raise RuntimeError("No base character meshes remain for export")

    export_objects = retained_base_meshes + retained_outfit_meshes + [base_rig]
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
        "status": "test_build_exported",
        "base_character": str(base_path),
        "outfit_source": str(outfit_path),
        "output": str(output_path),
        "base_armature": base_rig.name,
        "base_bone_count": len(base_bones),
        "outfit_bone_count": len(outfit_bones),
        "same_bone_names": base_bones == outfit_bones,
        "same_hierarchy": base_hierarchy == outfit_hierarchy,
        "base_only_bones": sorted(base_bones - outfit_bones),
        "outfit_only_bones": sorted(outfit_bones - base_bones),
        "base_armature_world_matrix": matrix_rows(base_rig.matrix_world),
        "outfit_armature_world_matrix": matrix_rows(outfit_rig.matrix_world),
        "outfit_to_base_world_conversion": matrix_rows(outfit_to_base),
        "base_mesh_count": len(retained_base_meshes),
        "outfit_mesh_count": len(retained_outfit_meshes),
        "total_mesh_count": len(retained_base_meshes) + len(retained_outfit_meshes),
        "outfit_meshes": outfit_records,
        "excluded_base_helpers": excluded_base_helpers,
        "excluded_outfit_helpers": excluded_helpers,
        "skeleton_policy": (
            "Original SwarmLord skeleton retained unchanged. No mannequin, "
            "animation library, retargeting, bone edits, or weight edits."
        ),
        "geometry_policy": (
            "Outfit vertex coordinates and vertex-group assignments retained. "
            "Only object coordinate-space transforms and Armature modifier "
            "targets changed."
        ),
        "body_geometry": (
            "Full original SwarmLord body retained for clipping inspection. "
            "No body geometry hidden or deleted."
        ),
        "validation_required": [
            "Open the exported GLB and inspect clothing placement and materials.",
            "Test representative existing SwarmLord animations in the game.",
            "Check shoulder, elbow, wrist, hip, knee, and ankle deformation.",
            "Do not treat successful export as proof of visual or animation compatibility.",
        ],
    }
    report_path.write_text(
        json.dumps(report, indent=2),
        encoding="utf-8",
    )

    print("TEST BUILD:", output_path)
    print("REPORT:", report_path)
    print("Base bones:", len(base_bones))
    print("Outfit bones:", len(outfit_bones))
    print("Same bone names:", base_bones == outfit_bones)
    print("Same hierarchy:", base_hierarchy == outfit_hierarchy)
    print("Retained outfit meshes:", len(retained_outfit_meshes))
    print("Excluded outfit helpers:", len(excluded_helpers))
    print("Excluded base helpers:", len(excluded_base_helpers))
    print("No mannequin or animation library imported.")


if __name__ == "__main__":
    main()
