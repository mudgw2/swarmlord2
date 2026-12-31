#!/usr/bin/env python3
"""
Prototype UAL1-to-human animation retargeting.

Run from the repository root:
  /usr/local/bin/blender --background --python tools/blender/retarget_human_animations.py

This is a staging/test pipeline only. It reads runtime human GLBs and the UAL1
animation library from public asset folders, then writes retargeted test GLBs
under model_samples/retargeted/. Original source assets are never changed.
"""

import bpy
import json
import os
import sys
from mathutils import Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUTPUT_DIR = os.path.join(ROOT, "model_samples", "retargeted")
SOURCE_RIG_PATH = os.path.join(ROOT, "public", "assets", "models", "animations", "UAL1_Standard.glb")

HUMAN_ASSETS = [
    ("Human_Male", os.path.join(ROOT, "public", "assets", "models", "races", "Human_Male.glb")),
    ("Human_Female", os.path.join(ROOT, "public", "assets", "models", "races", "Human_Female.glb")),
]

# Keep the first prototype focused on representative locomotion and combat.
TEST_CLIPS = [
    "Idle_Loop",
    "Walk_Loop",
    "Jog_Fwd_Loop",
    "Jump_Start",
    "Jump_Loop",
    "Jump_Land",
    "Sword_Attack",
]

SAMPLE_STEP = 1.0
MATRIX_EPSILON = 0.00001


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


def import_glb(path):
    if not os.path.isfile(path):
        raise FileNotFoundError(path)
    bpy.ops.import_scene.gltf(filepath=path)


def find_armature(label):
    rigs = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    if len(rigs) != 1:
        raise RuntimeError("{}: expected exactly one armature, found {}".format(label, len(rigs)))
    return rigs[0]


def action_frame_bounds(action):
    start, end = action.frame_range
    return int(round(start)), int(round(end))


def assign_action(rig, action):
    if rig.animation_data is None:
        rig.animation_data_create()
    rig.animation_data.action = action
    # Blender 4.4+ actions may use slots. The importer normally creates one
    # compatible slot; select it explicitly when available.
    slots = getattr(action, "slots", None)
    if slots and len(slots):
        try:
            rig.animation_data.action_slot = slots[0]
        except Exception:
            pass


def bone_depth(bone):
    depth = 0
    parent = bone.parent
    while parent:
        depth += 1
        parent = parent.parent
    return depth


def build_retargeted_action(scene, source_rig, target_rig, source_action, action_name, report):
    start, end = action_frame_bounds(source_action)
    if end <= start:
        raise RuntimeError("{} has an invalid frame range {}-{}".format(action_name, start, end))

    assign_action(source_rig, source_action)
    scene.frame_set(start)
    bpy.context.view_layer.update()

    source_rest = {bone.name: bone.matrix_local.copy() for bone in source_rig.data.bones}
    target_rest = {bone.name: bone.matrix_local.copy() for bone in target_rig.data.bones}
    shared_names = sorted(set(source_rest) & set(target_rest))
    missing = sorted(set(source_rest) - set(target_rest))
    if missing:
        raise RuntimeError("{}: target is missing source bones: {}".format(action_name, missing))

    target_pose_bones = {bone.name: target_rig.pose.bones[bone.name] for bone in target_rig.data.bones}
    ordered_names = sorted(shared_names, key=lambda name: bone_depth(target_rig.data.bones[name]))

    baked = bpy.data.actions.new(name=action_name)
    assign_action(target_rig, baked)
    target_rig.animation_data.action = baked

    max_transform_delta = 0.0
    sample_count = 0

    for frame in range(start, end + 1, int(SAMPLE_STEP)):
        scene.frame_set(frame)
        bpy.context.view_layer.update()

        source_pose = {
            name: source_rig.pose.bones[name].matrix.copy()
            for name in shared_names
        }

        # Retarget each bone in its PARENT-LOCAL space. PoseBone.matrix and
        # Bone.matrix_local are armature-space matrices, so directly applying
        # an armature-space rest delta to every child compounds parent motion.
        # Convert source rest/pose matrices to local space, transfer that local
        # delta onto the target local rest matrix, then rebuild the target
        # armature-space matrix from the already-retargeted parent.
        desired_matrices = {}
        for name in ordered_names:
            source_bone = source_rig.data.bones[name]
            target_bone = target_rig.data.bones[name]
            source_parent = source_bone.parent
            target_parent = target_bone.parent

            if source_parent:
                source_rest_local = (
                    source_rest[source_parent.name].inverted_safe() @ source_rest[name]
                )
                source_pose_local = (
                    source_pose[source_parent.name].inverted_safe() @ source_pose[name]
                )
            else:
                source_rest_local = source_rest[name]
                source_pose_local = source_pose[name]

            if target_parent:
                target_rest_local = (
                    target_rest[target_parent.name].inverted_safe() @ target_rest[name]
                )
                target_parent_pose = desired_matrices[target_parent.name]
            else:
                target_rest_local = target_rest[name]
                target_parent_pose = Matrix.Identity(4)

            local_delta = source_rest_local.inverted_safe() @ source_pose_local
            desired_local = target_rest_local @ local_delta
            desired = target_parent_pose @ desired_local

            desired_matrices[name] = desired
            target_pose_bones[name].matrix = desired

        bpy.context.view_layer.update()

        for name in ordered_names:
            pose_bone = target_pose_bones[name]
            pose_bone.rotation_mode = "QUATERNION"
            pose_bone.keyframe_insert(data_path="location", frame=frame, group=name)
            pose_bone.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=name)
            pose_bone.keyframe_insert(data_path="scale", frame=frame, group=name)

            actual = pose_bone.matrix
            desired = desired_matrices[name]
            delta_value = max(
                abs(actual[row][col] - desired[row][col])
                for row in range(4) for col in range(4)
            )
            max_transform_delta = max(max_transform_delta, delta_value)

        sample_count += 1

    baked["frame_start"] = start
    baked["frame_end"] = end
    report["clips"][action_name] = {
        "source_frame_start": start,
        "source_frame_end": end,
        "sample_count": sample_count,
        "bones_baked": len(ordered_names),
        "max_post_assignment_matrix_delta": round(max_transform_delta, 8),
    }
    return baked


def add_nla_strip(rig, action, index):
    if rig.animation_data is None:
        rig.animation_data_create()
    track = rig.animation_data.nla_tracks.new()
    track.name = action.name
    track.is_solo = False
    start = int(round(action.frame_start))
    strip = track.strips.new(action.name, start, action)
    strip.name = action.name
    strip.blend_type = "REPLACE"
    strip.extrapolation = "NOTHING"
    return strip


def process_human(label, human_path):
    clear_scene()
    import_glb(human_path)
    target_rig = find_armature(label)
    target_meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]

    # Import the animation library into the same scene so both rigs can be
    # evaluated together and their actual rest hierarchies can be compared.
    import_glb(SOURCE_RIG_PATH)
    rigs = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    source_candidates = [rig for rig in rigs if rig != target_rig]
    if len(source_candidates) != 1:
        raise RuntimeError("{}: expected one imported UAL1 rig, found {}".format(label, len(source_candidates)))
    source_rig = source_candidates[0]

    source_rest_signature = {
        bone.name: (bone.parent.name if bone.parent else None)
        for bone in source_rig.data.bones
    }
    target_signature = {
        bone.name: (bone.parent.name if bone.parent else None)
        for bone in target_rig.data.bones
    }
    if source_rest_signature != target_signature:
        raise RuntimeError("{} does not have the exact UAL1 bone hierarchy.".format(label))

    # Keep source library objects in the scene for evaluation, but never export them.
    source_rig.hide_render = True
    source_meshes = [
        obj for obj in bpy.context.scene.objects
        if obj.type == "MESH" and obj not in target_meshes
    ]
    for obj in source_meshes:
        obj.hide_render = True

    available_actions = {action.name: action for action in bpy.data.actions}
    missing_clips = [name for name in TEST_CLIPS if name not in available_actions]
    if missing_clips:
        raise RuntimeError("UAL1 is missing requested clips: {}".format(missing_clips))

    # Store the source actions by name; actions remain available while we bake.
    selected_actions = [(name, available_actions[name]) for name in TEST_CLIPS]
    target_rig.animation_data_clear()
    result = {
        "character": label,
        "source": os.path.relpath(human_path, ROOT),
        "output": os.path.join("model_samples", "retargeted", label + "_UAL1_Test.glb"),
        "clips": {},
    }

    baked_actions = []
    scene = bpy.context.scene
    for name, source_action in selected_actions:
        baked = build_retargeted_action(
            scene, source_rig, target_rig, source_action, name, result
        )
        baked_actions.append(baked)

    # Export only the target character and its newly baked actions.
    target_rig.animation_data_clear()
    for index, action in enumerate(baked_actions):
        add_nla_strip(target_rig, action, index)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in target_meshes:
        obj.select_set(True)
    target_rig.select_set(True)
    bpy.context.view_layer.objects.active = target_rig

    os.makedirs(OUTPUT_DIR, exist_ok=True)
    output_path = os.path.join(OUTPUT_DIR, label + "_UAL1_Test.glb")
    bpy.ops.export_scene.gltf(
        filepath=output_path,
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
        export_yup=True,
        export_nla_strips=True,
    )

    result["output"] = os.path.relpath(output_path, ROOT)
    result["exported_clip_count"] = len(baked_actions)
    return result


def main():
    if not os.path.isfile(SOURCE_RIG_PATH):
        raise FileNotFoundError("Missing UAL1 animation library: " + SOURCE_RIG_PATH)

    # Read the source action names once for clear diagnostics.
    clear_scene()
    import_glb(SOURCE_RIG_PATH)
    source_rig = find_armature("UAL1")
    source_actions = list(bpy.data.actions)
    print("UAL1 source rig: {} bones, {} actions".format(
        len(source_rig.data.bones), len(source_actions)
    ))
    print("Available actions: {}".format([action.name for action in source_actions]))

    results = []
    errors = []
    for label, human_path in HUMAN_ASSETS:
        try:
            result = process_human(label, human_path)
            results.append(result)
            print("RETARGETED {} -> {}".format(label, result["output"]))
            for clip_name, clip in result["clips"].items():
                print("  {}: frames {}-{}, samples={}, bones={}, matrix_delta={}".format(
                    clip_name,
                    clip["source_frame_start"],
                    clip["source_frame_end"],
                    clip["sample_count"],
                    clip["bones_baked"],
                    clip["max_post_assignment_matrix_delta"],
                ))
        except Exception as exc:
            errors.append({"character": label, "error": str(exc)})
            print("ERROR {}: {}".format(label, exc))

    report = {
        "blender_version": bpy.app.version_string,
        "source_animation_library": "public/assets/models/animations/UAL1_Standard.glb",
        "test_clips": TEST_CLIPS,
        "results": results,
        "errors": errors,
        "warning": "Prototype output requires visual inspection before runtime use.",
    }
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    report_path = os.path.join(OUTPUT_DIR, "retarget_report.json")
    with open(report_path, "w", encoding="utf-8") as handle:
        json.dump(report, handle, indent=2)

    print("Retarget test complete: {} successful, {} errors.".format(len(results), len(errors)))
    print("Report: {}".format(report_path))
    if errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
