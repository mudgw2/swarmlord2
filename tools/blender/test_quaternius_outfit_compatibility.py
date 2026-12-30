#!/usr/bin/env python3
"""
Quaternius Universal Base Character outfit compatibility audit.

Imports the existing character, Quaternius outfit, and Universal Animation
Library. It compares rest-pose matrices and, where Blender exposes compatible
legacy action curves, applies the same action directly to both existing rigs
and samples evaluated mesh bounds.

No skeleton is renamed, rebuilt, edited, or retargeted. Source assets are
read-only. Reports are written under reports/quaternius_compatibility/.

Example:
  blender -b --python tools/blender/test_quaternius_outfit_compatibility.py -- \\
    --base public/assets/models/races/Human_Male.glb \\
    --outfit "model_samples/quaternius/Exports/glTF (Godot-Unreal)/Outfits/Male_Peasant.gltf" \\
    --animation public/assets/models/animations/UAL1_Standard.glb
"""
import bpy
import sys
import json
import argparse
import re
from pathlib import Path
from mathutils import Vector

def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", required=True)
    parser.add_argument("--outfit", default="model_samples/quaternius/Exports/glTF (Godot-Unreal)/Outfits/Male_Peasant.gltf")
    parser.add_argument("--animation", default="public/assets/models/animations/UAL1_Standard.glb")
    parser.add_argument("--output", default="reports/quaternius_compatibility")
    parser.add_argument("--render", action="store_true")
    parser.add_argument("--samples", type=int, default=5, help="Number of frames sampled per action, minimum 2")
    return parser.parse_args(argv)

def import_asset(path):
    ext = path.suffix.lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(path))
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(path), automatic_bone_orientation=False)
    else:
        raise RuntimeError("Unsupported asset format: " + ext)

def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)

def get_armatures(objects):
    return [obj for obj in objects if obj.type == "ARMATURE"]

def get_meshes(objects):
    return [obj for obj in objects if obj.type == "MESH"]

def hierarchy(armature):
    return sorted((bone.name, bone.parent.name if bone.parent else None) for bone in armature.data.bones)

def rest_pose_comparison(base, outfit):
    base_names = set(base.data.bones.keys())
    outfit_names = set(outfit.data.bones.keys())
    common = sorted(base_names & outfit_names)
    per_bone = []
    max_delta = 0.0
    for name in common:
        a = base.data.bones[name].matrix_local
        b = outfit.data.bones[name].matrix_local
        delta = max(abs(a[row][col] - b[row][col]) for row in range(4) for col in range(4))
        max_delta = max(max_delta, delta)
        translation_delta = (a.translation - b.translation).length
        rotation_delta = a.to_quaternion().rotation_difference(b.to_quaternion()).angle
        scale_a, scale_b = a.to_scale(), b.to_scale()
        scale_delta = max(abs(scale_a[i] - scale_b[i]) for i in range(3))
        per_bone.append({
            "bone": name,
            "max_matrix_delta": round(float(delta), 8),
            "translation_delta": round(float(translation_delta), 8),
            "rotation_delta_degrees": round(float(rotation_delta * 57.295779513), 6),
            "scale_delta": round(float(scale_delta), 8)
        })
    return {
        "same_bone_names": base_names == outfit_names,
        "same_hierarchy": hierarchy(base) == hierarchy(outfit),
        "shared_bones": len(base_names & outfit_names),
        "base_only_bones": sorted(base_names - outfit_names),
        "outfit_only_bones": sorted(outfit_names - base_names),
        "max_rest_matrix_delta": round(float(max_delta), 8),
        "rest_matrices_match_within_1e-5": max_delta <= 1e-5,
        "per_bone_rest_matrix_deltas": per_bone
    }

def action_channelbags(action):
    """Return all F-curves and their owning slots for legacy or layered actions."""
    result = []
    try:
        for curve in action.fcurves:
            result.append((curve, None))
    except Exception:
        pass
    try:
        for layer in action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    for curve in bag.fcurves:
                        result.append((curve, bag.slot))
    except Exception:
        pass
    # Avoid duplicate curves if a Blender version exposes both interfaces.
    unique = {}
    for curve, slot in result:
        key = curve.as_pointer()
        unique[key] = (curve, slot)
    return list(unique.values())

def action_channels(action):
    names = set()
    records = []
    for curve, slot in action_channelbags(action):
        match = re.search(r'pose\.bones\["([^"]+)"\]', curve.data_path)
        if match:
            names.add(match.group(1))
        records.append({
            "data_path": curve.data_path,
            "array_index": curve.array_index,
            "slot": slot.identifier if slot else None,
            "slot_target_id_type": slot.target_id_type if slot else None
        })
    return names, records

def slot_for_action(action, preferred_slot=None):
    bags = action_channelbags(action)
    slots = [slot for _, slot in bags if slot is not None]
    if preferred_slot is not None:
        for slot in slots:
            if slot.identifier == preferred_slot.identifier:
                return slot
    if slots:
        return slots[0]
    try:
        return next((slot for slot in action.slots if slot.target_id_type == "OBJECT"), None)
    except Exception:
        return None

def bounds_for_meshes(meshes):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    points = []
    for obj in meshes:
        evaluated = obj.evaluated_get(depsgraph)
        mesh = None
        try:
            mesh = evaluated.to_mesh()
            if mesh:
                matrix = evaluated.matrix_world
                points.extend(matrix @ vertex.co for vertex in mesh.vertices)
        finally:
            if mesh:
                evaluated.to_mesh_clear()
    if not points:
        return None
    return {
        "min": [round(float(min(p[i] for p in points)), 6) for i in range(3)],
        "max": [round(float(max(p[i] for p in points)), 6) for i in range(3)]
    }

def sample_action(action, armature, meshes, sample_count, preferred_slot=None):
    names, channel_records = action_channels(action)
    rig_names = set(armature.data.bones.keys())
    missing = sorted(names - rig_names)
    slot = slot_for_action(action, preferred_slot)
    if not names or missing:
        return {
            "status": "not_applied",
            "reason": "No readable bone F-curves in legacy or layered action data" if not names else "Action references bones absent from this rig",
            "channel_count": len(channel_records),
            "action_bones": sorted(names),
            "missing_action_bones": missing,
            "available_slot": slot.identifier if slot else None
        }
    if slot is None:
        return {"status": "not_applied", "reason": "No Action Slot found for this animation", "channel_count": len(channel_records)}
    if not armature.animation_data:
        armature.animation_data_create()
    try:
        armature.animation_data.action = action
        armature.animation_data.action_slot = slot
    except Exception as exc:
        return {"status": "not_applied", "reason": "Blender rejected action or slot assignment: " + str(exc), "channel_count": len(channel_records), "slot": slot.identifier}
    scene = bpy.context.scene
    start = int(action.frame_range[0])
    end = int(action.frame_range[1])
    if end < start:
        start, end = end, start
    count = max(2, sample_count)
    frames = sorted(set(round(start + (end - start) * i / (count - 1)) for i in range(count)))
    samples = []
    for frame in frames:
        scene.frame_set(frame)
        bpy.context.view_layer.update()
        samples.append({"frame": frame, "bounds": bounds_for_meshes(meshes)})
    valid_bounds = [item["bounds"] for item in samples if item["bounds"]]
    changed = len(valid_bounds) >= 2 and any(valid_bounds[0] != item for item in valid_bounds[1:])
    return {
        "status": "sampled",
        "channel_count": len(channel_records),
        "action_bone_count": len(names),
        "matched_action_bones": len(names & rig_names),
        "slot": slot.identifier,
        "frame_range": [start, end],
        "samples": samples,
        "mesh_bounds_changed": changed
    }

def mesh_report(objects, source_root):
    records = []
    for obj in get_meshes(objects):
        group_names = {group.index: group.name for group in obj.vertex_groups}
        weighted_groups = set()
        weighted_vertices = 0
        for vertex in obj.data.vertices:
            assigned = [item for item in vertex.groups if item.weight > 0.0001]
            if assigned:
                weighted_vertices += 1
                weighted_groups.update(group_names.get(item.group, "") for item in assigned)
        materials = []
        for material in obj.data.materials:
            if not material:
                continue
            textures = []
            if material.use_nodes and material.node_tree:
                for node in material.node_tree.nodes:
                    if node.type != "TEX_IMAGE" or not node.image:
                        continue
                    raw = node.image.filepath
                    resolved = Path(bpy.path.abspath(raw)) if raw else None
                    if resolved and not resolved.is_absolute():
                        resolved = source_root / resolved
                    textures.append({
                        "image": node.image.name,
                        "path": raw,
                        "resolved_path": str(resolved) if resolved else None,
                        "exists": bool(resolved and resolved.exists())
                    })
            materials.append({"name": material.name, "textures": textures})
        records.append({
            "object": obj.name,
            "vertices": len(obj.data.vertices),
            "polygons": len(obj.data.polygons),
            "weighted_vertices": weighted_vertices,
            "unweighted_vertices": len(obj.data.vertices) - weighted_vertices,
            "weighted_groups": sorted(name for name in weighted_groups if name),
            "has_armature_modifier": any(mod.type == "ARMATURE" for mod in obj.modifiers),
            "materials": materials
        })
    return records

def render_preview(objects, output_dir):
    """Render clean rest-pose front, side, and rear inspection views."""
    meshes = get_meshes(objects)
    points = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
    if not points:
        return []

    low = Vector(tuple(min(point[i] for point in points) for i in range(3)))
    high = Vector(tuple(max(point[i] for point in points) for i in range(3)))
    center = (low + high) * 0.5
    dimensions = high - low
    span = max(dimensions.length, 1.0)

    # Animation sampling above is for compatibility testing. Always render
    # the inspection images in the original rest pose.
    for rig in get_armatures(objects):
        if rig.animation_data:
            rig.animation_data.action = None
            try:
                rig.animation_data.action_slot = None
            except Exception:
                pass
    scene = bpy.context.scene
    scene.frame_set(1)
    bpy.context.view_layer.update()

    bpy.ops.object.camera_add(location=center + Vector((0, -span * 3.0, 0)))
    camera = bpy.context.object
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = max(dimensions.z * 1.18, max(dimensions.x, dimensions.y) * 1.45, 1.0)
    scene.camera = camera

    # Broad, consistent lighting makes clothing silhouette and clipping
    # easier to compare across all three views.
    for location, energy, size in [
        (center + Vector((span, -span * 1.5, span * 1.5)), 1800, span),
        (center + Vector((-span, -span, span * 0.8)), 1100, span * 0.9),
        (center + Vector((0, span, span)), 900, span * 0.8)
    ]:
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.data.energy = energy
        light.data.shape = "DISK"
        light.data.size = size
        light.rotation_euler = (center - light.location).to_track_quat("-Z", "Y").to_euler()

    available_engines = set(scene.render.bl_rna.properties["engine"].enum_items.keys())
    preferred_engines = ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "BLENDER_WORKBENCH", "CYCLES")
    scene.render.engine = next((engine for engine in preferred_engines if engine in available_engines), None)
    if scene.render.engine is None:
        raise RuntimeError("No supported Blender render engine is available: " + ", ".join(sorted(available_engines)))

    scene.render.resolution_x = 900
    scene.render.resolution_y = 1200
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False

    views = [
        ("front", Vector((0, -1, 0))),
        ("side", Vector((1, 0, 0))),
        ("rear", Vector((0, 1, 0)))
    ]
    generated = []
    for name, direction in views:
        camera.location = center + direction * (span * 3.0)
        camera.rotation_euler = (center - camera.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(output_dir / ("character_outfit_preview_" + name + ".png"))
        bpy.ops.render.render(write_still=True)
        generated.append(scene.render.filepath)

    return generated

def main():
    args = parse_args()
    base_path = Path(args.base).resolve()
    outfit_path = Path(args.outfit).resolve()
    animation_path = Path(args.animation).resolve()
    output = Path(args.output).resolve()
    output.mkdir(parents=True, exist_ok=True)
    for path, label in ((base_path, "Base character"), (outfit_path, "Outfit"), (animation_path, "Animation library")):
        if not path.is_file():
            raise FileNotFoundError(label + " not found: " + str(path))

    clear_scene()
    import_asset(base_path)
    base_objects = list(bpy.context.scene.objects)
    base_rigs = get_armatures(base_objects)
    if not base_rigs:
        raise RuntimeError("Base character import contains no armature")
    base_rig = base_rigs[0]
    base_meshes = get_meshes(base_objects)

    import_asset(outfit_path)
    outfit_objects = [obj for obj in bpy.context.scene.objects if obj not in base_objects]
    outfit_rigs = get_armatures(outfit_objects)
    if not outfit_rigs:
        raise RuntimeError("Outfit import contains no armature")
    outfit_rig = outfit_rigs[0]
    outfit_meshes = get_meshes(outfit_objects)

    structure = rest_pose_comparison(base_rig, outfit_rig)
    base_hierarchy = hierarchy(base_rig)
    outfit_hierarchy = hierarchy(outfit_rig)

    # Record original rest-pose mesh bounds before importing/applying animation.
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    base_rest_bounds = bounds_for_meshes(base_meshes)
    outfit_rest_bounds = bounds_for_meshes(outfit_meshes)

    import_asset(animation_path)
    animation_objects = [obj for obj in bpy.context.scene.objects if obj not in base_objects and obj not in outfit_objects]
    animation_rigs = get_armatures(animation_objects)
    actions = list(bpy.data.actions)
    animation_rig_records = [{
        "object": rig.name,
        "bone_count": len(rig.data.bones),
        "bone_names": sorted(rig.data.bones.keys()),
        "same_bone_names_as_character": set(rig.data.bones.keys()) == set(base_rig.data.bones.keys()),
        "same_hierarchy_as_character": hierarchy(rig) == base_hierarchy,
        "assigned_action": rig.animation_data.action.name if rig.animation_data and rig.animation_data.action else None,
        "assigned_slot": rig.animation_data.action_slot.identifier if rig.animation_data and rig.animation_data.action_slot else None
    } for rig in animation_rigs]

    # The glTF importer normally assigns each clip to its source armature and
    # slot. Reuse that exact slot when applying the action to the two test rigs.
    source_slots = {}
    for rig in animation_rigs:
        if rig.animation_data and rig.animation_data.action and rig.animation_data.action_slot:
            source_slots[rig.animation_data.action.name] = rig.animation_data.action_slot

    action_reports = []
    for action in actions:
        names, channel_records = action_channels(action)
        preferred_slot = source_slots.get(action.name)
        base_result = sample_action(action, base_rig, base_meshes, args.samples, preferred_slot)
        outfit_result = sample_action(action, outfit_rig, outfit_meshes, args.samples, preferred_slot)
        action_reports.append({
            "action": action.name,
            "frame_range": [float(action.frame_range[0]), float(action.frame_range[1])],
            "channel_count": len(channel_records),
            "bone_channels": sorted(names),
            "channel_examples": channel_records[:12],
            "base_character": base_result,
            "outfit": outfit_result
        })

    report = {
        "base_character": str(base_path),
        "outfit": str(outfit_path),
        "animation_library": str(animation_path),
        "method": "Direct imports; rest-pose matrix comparison; direct action assignment only where readable bone channels match. No retargeting or skeleton edits.",
        "structural_and_rest_pose_comparison": structure,
        "base_meshes": mesh_report(base_objects, base_path.parent),
        "outfit_meshes": mesh_report(outfit_objects, outfit_path.parent),
        "base_rest_bounds": base_rest_bounds,
        "outfit_rest_bounds": outfit_rest_bounds,
        "animation_library_armatures": animation_rig_records,
        "animation_actions": action_reports,
        "limitations": [
            "Actions are inspected through both legacy F-curves and Blender layered Action channelbags, and assigned with their Action Slots.",
            "Changing evaluated mesh bounds demonstrates deformation, but does not replace visual review of every sampled pose.",
            "The audit does not modify source assets, bind meshes, or change skeletons."
        ]
    }
    json_path = output / "compatibility_audit.json"
    md_path = output / "compatibility_audit.md"
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    lines = [
        "# Quaternius outfit compatibility audit", "",
        f"- Base: `{base_path}`",
        f"- Outfit: `{outfit_path}`",
        f"- Animation library: `{animation_path}`",
        "- Skeletons: imported and tested independently; no retargeting or edits.", "",
        "## Skeleton and rest pose",
        f"- Same bone names: **{structure['same_bone_names']}**",
        f"- Same hierarchy: **{structure['same_hierarchy']}**",
        f"- Shared bones: {structure['shared_bones']}",
        f"- Maximum rest-matrix delta: {structure['max_rest_matrix_delta']}",
        f"- Rest matrices within tolerance: **{structure['rest_matrices_match_within_1e-5']}**", "",
        "## Outfit meshes"
    ]
    for mesh in report["outfit_meshes"]:
        lines.append(f"- {mesh['object']}: {mesh['vertices']} vertices; {mesh['weighted_vertices']} weighted; {mesh['unweighted_vertices']} unweighted; armature modifier: {mesh['has_armature_modifier']}")
    lines.extend(["", "## Animation actions"])
    if not action_reports:
        lines.append("No actions were imported from the animation library.")
    for item in action_reports:
        lines.append(f"- **{item['action']}**: base={item['base_character']['status']}; outfit={item['outfit']['status']}; outfit bounds changed={item['outfit'].get('mesh_bounds_changed', False)}")
    lines.extend(["", "## Limitations"])
    lines.extend("- " + note for note in report["limitations"])
    md_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    if args.render:
        preview_files = render_preview(base_objects + outfit_objects, output)
        for preview_file in preview_files:
            print("Preview image:", preview_file)
    print("JSON report:", json_path)
    print("Markdown report:", md_path)
    print("Rest pose comparison:", json.dumps({key: value for key, value in structure.items() if key != "per_bone_rest_matrix_deltas"}, indent=2))
    print("Animation actions:", len(action_reports))

if __name__ == "__main__":
    main()
