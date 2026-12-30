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
        per_bone.append({"bone": name, "max_matrix_delta": round(float(delta), 8)})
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

def action_bone_names(action):
    names = set()
    # Blender legacy actions expose fcurves; layered actions may not.
    try:
        curves = list(action.fcurves)
    except Exception:
        curves = []
    for curve in curves:
        match = re.search(r'pose\\.bones\\["([^"]+)"\\]', curve.data_path)
        if match:
            names.add(match.group(1))
    return names, len(curves)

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

def sample_action(action, armature, meshes, sample_count):
    names, curve_count = action_bone_names(action)
    rig_names = set(armature.data.bones.keys())
    missing = sorted(names - rig_names)
    if not names or missing:
        return {
            "status": "not_applied",
            "reason": "No readable legacy bone curves" if not names else "Action references bones absent from this rig",
            "curve_count": curve_count,
            "action_bones": sorted(names),
            "missing_action_bones": missing
        }
    if not armature.animation_data:
        armature.animation_data_create()
    try:
        armature.animation_data.action = action
    except Exception as exc:
        return {"status": "not_applied", "reason": "Blender rejected direct action assignment: " + str(exc), "curve_count": curve_count}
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
    changed = False
    valid_bounds = [item["bounds"] for item in samples if item["bounds"]]
    if len(valid_bounds) >= 2:
        changed = any(valid_bounds[0] != item for item in valid_bounds[1:])
    return {
        "status": "sampled",
        "curve_count": curve_count,
        "action_bone_count": len(names),
        "matched_action_bones": len(names & rig_names),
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

def render_preview(objects, output_file):
    meshes = get_meshes(objects)
    points = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
    if not points:
        return False
    low = Vector(tuple(min(point[i] for point in points) for i in range(3)))
    high = Vector(tuple(max(point[i] for point in points) for i in range(3)))
    center = (low + high) * 0.5
    span = max((high - low).length, 1.0)
    bpy.ops.object.camera_add(location=center + Vector((span * 1.8, -span * 2.8, span * 1.1)))
    camera = bpy.context.object
    camera.rotation_euler = (center - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = 55
    bpy.context.scene.camera = camera
    for location, energy, size in [
        (center + Vector((span, -span, span * 2)), 1500, span),
        (center + Vector((-span, -span * 0.5, span)), 900, span * 0.8)
    ]:
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.data.energy = energy
        light.data.shape = "DISK"
        light.data.size = size
        light.rotation_euler = (center - light.location).to_track_quat("-Z", "Y").to_euler()
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 1100
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(output_file)
    bpy.ops.render.render(write_still=True)
    return True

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
        "same_hierarchy_as_character": hierarchy(rig) == base_hierarchy
    } for rig in animation_rigs]

    action_reports = []
    for action in actions:
        names, curve_count = action_bone_names(action)
        base_result = sample_action(action, base_rig, base_meshes, args.samples)
        outfit_result = sample_action(action, outfit_rig, outfit_meshes, args.samples)
        action_reports.append({
            "action": action.name,
            "frame_range": [float(action.frame_range[0]), float(action.frame_range[1])],
            "legacy_curve_count": curve_count,
            "bone_channels": sorted(names),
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
            "Animation actions without readable legacy F-curves are reported as not_applied; layered Blender actions require separate slot-aware handling.",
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
        render_preview(base_objects + outfit_objects, output / "character_outfit_preview.png")
    print("JSON report:", json_path)
    print("Markdown report:", md_path)
    print("Rest pose comparison:", json.dumps({key: value for key, value in structure.items() if key != "per_bone_rest_matrix_deltas"}, indent=2))
    print("Animation actions:", len(action_reports))

if __name__ == "__main__":
    main()
