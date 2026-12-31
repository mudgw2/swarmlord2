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

    # The outfit and character use different bind spaces even though their
    # bone names and hierarchy match. Repointing the Armature modifier alone
    # is not a valid retarget: it leaves the outfit's source bind-space data
    # attached to the target rig and produces incorrect skin deformation.
    #
    # Evaluate each outfit mesh once against its OWN armature in REST position,
    # bake those evaluated rest-pose positions into the target armature's local
    # space, then attach the unchanged vertex groups to the target armature.
    # This preserves the garment's actual rest-pose world shape and weights;
    # only its local coordinate representation changes.
    if abs(base_rig.matrix_world.determinant()) < 1e-8:
        raise RuntimeError("Base armature has a non-invertible world transform")
    if abs(outfit_rig.matrix_world.determinant()) < 1e-8:
        raise RuntimeError("Outfit armature has a non-invertible world transform")

    target_world_to_local = base_rig.matrix_world.inverted()
    outfit_to_base = base_rig.matrix_world @ outfit_rig.matrix_world.inverted()
    outfit_rig.data.pose_position = "REST"
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()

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
        non_armature_modifiers = [
            modifier.name for modifier in mesh.modifiers
            if modifier.type != "ARMATURE"
        ]
        if len(armature_modifiers) != 1:
            raise RuntimeError(
                f"{mesh.name} must have exactly one source Armature modifier; "
                f"found {len(armature_modifiers)}"
            )
        if non_armature_modifiers:
            raise RuntimeError(
                f"{mesh.name} has non-Armature modifiers "
                f"({', '.join(non_armature_modifiers)}). Refusing to bake "
                "unknown geometry operations into the garment."
            )

        missing_groups.update(set(weights["weighted_groups"]) - base_bones)

        evaluated_object = mesh.evaluated_get(depsgraph)
        evaluated_mesh = evaluated_object.to_mesh(
            preserve_all_data_layers=True,
            depsgraph=depsgraph,
        )
        try:
            if len(evaluated_mesh.vertices) != len(mesh.data.vertices):
                raise RuntimeError(
                    f"{mesh.name} changed vertex count during rest-pose "
                    "evaluation; refusing to remap its weights."
                )

            baked_positions = [
                target_world_to_local @ (
                    evaluated_object.matrix_world @ vertex.co
                )
                for vertex in evaluated_mesh.vertices
            ]
        finally:
            evaluated_object.to_mesh_clear()

        # Write only the evaluated rest-pose coordinates back to the original
        # mesh datablock. Topology, vertex order, groups, weights, UVs and
        # materials remain intact.
        for vertex, position in zip(mesh.data.vertices, baked_positions):
            vertex.co = position

        # The baked coordinates are now in base-rig local space. Remove the
        # source modifier and create a fresh target modifier; never reuse the
        # source skeleton's inverse-bind state.
        while mesh.modifiers:
            mesh.modifiers.remove(mesh.modifiers[0])
        mesh.parent = None
        mesh.matrix_world = base_rig.matrix_world.copy()
        target_modifier = mesh.modifiers.new(
            name="SwarmLord_RestSpace_Armature",
            type="ARMATURE",
        )
        target_modifier.object = base_rig
        target_modifier.use_vertex_groups = True
        target_modifier.use_bone_envelopes = False

        retained_outfit_meshes.append(mesh)
        outfit_records.append({
            "mesh": mesh.name,
            **weights,
            "source_armature_modifier_count": len(armature_modifiers),
            "target_armature": base_rig.name,
            "rest_pose_baked_to_target_space": True,
            "vertex_groups_changed": False,
            "weights_changed": False,
            "topology_changed": False,
            "rest_pose_world_shape_preserved": True,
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
        "outfit_to_base_world_conversion": matrix_rows(outfit_to_base),
        "base_mesh_count": len(retained_base_meshes),
        "outfit_mesh_count": len(retained_outfit_meshes),
        "total_mesh_count": len(retained_base_meshes) + len(retained_outfit_meshes),
        "outfit_meshes": outfit_records,
        "excluded_base_helpers": excluded_base_helpers,
        "excluded_outfit_helpers": excluded_helpers,
        "skeleton_policy": (
            "Original SwarmLord skeleton retained unchanged. Outfit rest-pose "
            "geometry is baked from its source armature into target rig-local "
            "space; no mannequin, animation library, bone edits, or weight edits."
        ),
        "geometry_policy": (
            "Outfit rest-pose world shape, topology, vertex order, vertex-group "
            "assignments, weights, UVs and materials are preserved. Local vertex "
            "coordinates are rebased into target-rig space before applying a new "
            "Armature modifier."
        ),
        "body_geometry": (
            "Full original SwarmLord body retained for clipping inspection. "
            "No body geometry hidden or deleted."
        ),
        "validation_required": [
            "Open the exported GLB and confirm the garment rest pose matches the source.",
            "Test representative existing SwarmLord animations in the game.",
            "Check shoulder, elbow, wrist, hip, knee, and ankle deformation.",
            "Confirm no double transform occurs from the target armature modifier.",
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
