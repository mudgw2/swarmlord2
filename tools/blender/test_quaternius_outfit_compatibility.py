#!/usr/bin/env python3
"""
Quaternius outfit compatibility audit against an existing SwarmLord character.

This script imports ONLY the requested SwarmLord base character and outfit.
It does not import an animation library, mannequin, preview character, or
external rig. It compares the two imported armatures and reports mesh weights,
materials, texture paths, and rest-pose bounds.

No skeleton is renamed, rebuilt, edited, or retargeted. Source assets are
read-only. Reports are written under reports/quaternius_compatibility/.
"""
import bpy
import sys
import json
import argparse
from pathlib import Path
from mathutils import Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", required=True)
    parser.add_argument(
        "--outfit",
        default="model_samples/quaternius/Exports/glTF (Godot-Unreal)/Outfits/Male_Peasant.gltf",
    )
    parser.add_argument("--output", default="reports/quaternius_compatibility")
    parser.add_argument("--render", action="store_true")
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
    return sorted(
        (bone.name, bone.parent.name if bone.parent else None)
        for bone in armature.data.bones
    )


def rest_pose_comparison(base, outfit):
    base_names = set(base.data.bones.keys())
    outfit_names = set(outfit.data.bones.keys())
    common = sorted(base_names & outfit_names)
    per_bone = []
    max_delta = 0.0

    for name in common:
        a = base.data.bones[name].matrix_local
        b = outfit.data.bones[name].matrix_local
        delta = max(
            abs(a[row][col] - b[row][col])
            for row in range(4)
            for col in range(4)
        )
        max_delta = max(max_delta, delta)
        translation_delta = (a.translation - b.translation).length
        rotation_delta = a.to_quaternion().rotation_difference(
            b.to_quaternion()
        ).angle
        scale_a, scale_b = a.to_scale(), b.to_scale()
        scale_delta = max(abs(scale_a[i] - scale_b[i]) for i in range(3))
        per_bone.append({
            "bone": name,
            "max_matrix_delta": round(float(delta), 8),
            "translation_delta": round(float(translation_delta), 8),
            "rotation_delta_degrees": round(float(rotation_delta * 57.295779513), 6),
            "scale_delta": round(float(scale_delta), 8),
        })

    return {
        "same_bone_names": base_names == outfit_names,
        "same_hierarchy": hierarchy(base) == hierarchy(outfit),
        "shared_bones": len(base_names & outfit_names),
        "base_only_bones": sorted(base_names - outfit_names),
        "outfit_only_bones": sorted(outfit_names - base_names),
        "max_rest_matrix_delta": round(float(max_delta), 8),
        "rest_matrices_match_within_1e-5": max_delta <= 1e-5,
        "per_bone_rest_matrix_deltas": per_bone,
    }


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
        "max": [round(float(max(p[i] for p in points)), 6) for i in range(3)],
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
                weighted_groups.update(
                    group_names.get(item.group, "") for item in assigned
                )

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
                        "exists": bool(resolved and resolved.exists()),
                    })

            materials.append({"name": material.name, "textures": textures})

        records.append({
            "object": obj.name,
            "vertices": len(obj.data.vertices),
            "polygons": len(obj.data.polygons),
            "weighted_vertices": weighted_vertices,
            "unweighted_vertices": len(obj.data.vertices) - weighted_vertices,
            "weighted_groups": sorted(name for name in weighted_groups if name),
            "has_armature_modifier": any(
                mod.type == "ARMATURE" for mod in obj.modifiers
            ),
            "materials": materials,
        })

    return records


def render_preview(objects, output_file):
    meshes = get_meshes(objects)
    points = [
        obj.matrix_world @ Vector(corner)
        for obj in meshes
        for corner in obj.bound_box
    ]
    if not points:
        return False

    low = Vector(tuple(min(point[i] for point in points) for i in range(3)))
    high = Vector(tuple(max(point[i] for point in points) for i in range(3)))
    center = (low + high) * 0.5
    span = max((high - low).length, 1.0)

    bpy.ops.object.camera_add(
        location=center + Vector((span * 1.8, -span * 2.8, span * 1.1))
    )
    camera = bpy.context.object
    camera.rotation_euler = (
        center - camera.location
    ).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = 55
    bpy.context.scene.camera = camera

    for location, energy, size in [
        (center + Vector((span, -span, span * 2)), 1500, span),
        (center + Vector((-span, -span * 0.5, span)), 900, span * 0.8),
    ]:
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.data.energy = energy
        light.data.shape = "DISK"
        light.data.size = size
        light.rotation_euler = (
            center - light.location
        ).to_track_quat("-Z", "Y").to_euler()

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
    output = Path(args.output).resolve()
    output.mkdir(parents=True, exist_ok=True)

    for path, label in (
        (base_path, "Base character"),
        (outfit_path, "Outfit"),
    ):
        if not path.is_file():
            raise FileNotFoundError(label + " not found: " + str(path))

    clear_scene()

    # Deliberately import only these two explicit input files.
    import_asset(base_path)
    base_objects = list(bpy.context.scene.objects)
    base_rigs = get_armatures(base_objects)
    if not base_rigs:
        raise RuntimeError("Base character import contains no armature")
    base_rig = base_rigs[0]
    base_meshes = get_meshes(base_objects)

    import_asset(outfit_path)
    outfit_objects = [
        obj for obj in bpy.context.scene.objects if obj not in base_objects
    ]
    outfit_rigs = get_armatures(outfit_objects)
    if not outfit_rigs:
        raise RuntimeError("Outfit import contains no armature")
    outfit_rig = outfit_rigs[0]
    outfit_meshes = get_meshes(outfit_objects)

    structure = rest_pose_comparison(base_rig, outfit_rig)

    # Capture rest-pose bounds only; no animation data is imported or applied.
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    base_rest_bounds = bounds_for_meshes(base_meshes)
    outfit_rest_bounds = bounds_for_meshes(outfit_meshes)

    report = {
        "base_character": str(base_path),
        "outfit": str(outfit_path),
        "method": (
            "Direct imports of the requested base character and outfit only; "
            "rest-pose matrix comparison. No animation library, mannequin, "
            "external rig, retargeting, or skeleton edits."
        ),
        "structural_and_rest_pose_comparison": structure,
        "base_meshes": mesh_report(base_objects, base_path.parent),
        "outfit_meshes": mesh_report(outfit_objects, outfit_path.parent),
        "base_rest_bounds": base_rest_bounds,
        "outfit_rest_bounds": outfit_rest_bounds,
        "limitations": [
            "This audit compares armature rest matrices and mesh data; it does not prove visual clothing fit.",
            "No animation data is imported or evaluated by this script.",
            "The audit does not modify source assets, bind meshes, or change skeletons.",
        ],
    }

    json_path = output / "compatibility_audit.json"
    md_path = output / "compatibility_audit.md"
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    lines = [
        "# Quaternius outfit compatibility audit",
        "",
        f"- Base: `{base_path}`",
        f"- Outfit: `{outfit_path}`",
        "- Imports: requested base character and outfit only.",
        "- Animation library/mannequin: not imported.",
        "- Skeletons: imported and tested independently; no retargeting or edits.",
        "",
        "## Skeleton and rest pose",
        f"- Same bone names: **{structure['same_bone_names']}**",
        f"- Same hierarchy: **{structure['same_hierarchy']}**",
        f"- Shared bones: {structure['shared_bones']}",
        f"- Maximum rest-matrix delta: {structure['max_rest_matrix_delta']}",
        f"- Rest matrices within tolerance: **{structure['rest_matrices_match_within_1e-5']}**",
        "",
        "## Outfit meshes",
    ]

    for mesh in report["outfit_meshes"]:
        lines.append(
            f"- {mesh['object']}: {mesh['vertices']} vertices; "
            f"{mesh['weighted_vertices']} weighted; "
            f"{mesh['unweighted_vertices']} unweighted; "
            f"armature modifier: {mesh['has_armature_modifier']}"
        )

    lines.extend(["", "## Limitations"])
    lines.extend("- " + note for note in report["limitations"])
    md_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    if args.render:
        render_preview(
            base_objects + outfit_objects,
            output / "character_outfit_preview.png",
        )

    print("JSON report:", json_path)
    print("Markdown report:", md_path)
    print(
        "Rest pose comparison:",
        json.dumps(
            {
                key: value
                for key, value in structure.items()
                if key != "per_bone_rest_matrix_deltas"
            },
            indent=2,
        ),
    )
    print("Imported object count:", len(base_objects) + len(outfit_objects))
    print("Animation imports: 0")


if __name__ == "__main__":
    main()
