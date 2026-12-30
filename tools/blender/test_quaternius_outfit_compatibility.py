#!/usr/bin/env python3
"""
Quaternius Universal Base Character outfit compatibility audit.

Imports ONLY the SwarmLord base character and the selected Quaternius outfit.
The Universal Animation Library mannequin is intentionally never imported,
referenced, or used by this script.

This is a read-only inspection: no clothing geometry, weights, transforms,
materials, meshes, or skeletons are adjusted. Optional previews show the
unmodified base character and unmodified imported outfit together.

Example:
  blender -b --python tools/blender/test_quaternius_outfit_compatibility.py -- \
    --base public/assets/models/races/Human_Male.glb \
    --outfit "model_samples/quaternius/Exports/glTF (Godot-Unreal)/Outfits/Male_Peasant.gltf" \
    --render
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
        default="model_samples/quaternius/Exports/glTF (Godot-Unreal)/Outfits/Male_Peasant.gltf"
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
    """Compare bone rest transforms in world space, without changing either rig."""
    base_names = set(base.data.bones.keys())
    outfit_names = set(outfit.data.bones.keys())
    common = sorted(base_names & outfit_names)
    per_bone = []
    maxima = {
        "translation_distance": 0.0,
        "rotation_angle_degrees": 0.0,
        "scale_component_delta": 0.0
    }

    for name in common:
        base_world = base.matrix_world @ base.data.bones[name].matrix_local
        outfit_world = outfit.matrix_world @ outfit.data.bones[name].matrix_local
        base_location, base_rotation, base_scale = base_world.decompose()
        outfit_location, outfit_rotation, outfit_scale = outfit_world.decompose()

        translation_delta = (base_location - outfit_location).length
        rotation_delta = base_rotation.rotation_difference(outfit_rotation).angle
        rotation_degrees = rotation_delta * 57.29577951308232
        scale_delta = max(
            abs(base_scale[index] - outfit_scale[index])
            for index in range(3)
        )

        maxima["translation_distance"] = max(
            maxima["translation_distance"], translation_delta
        )
        maxima["rotation_angle_degrees"] = max(
            maxima["rotation_angle_degrees"], rotation_degrees
        )
        maxima["scale_component_delta"] = max(
            maxima["scale_component_delta"], scale_delta
        )
        per_bone.append({
            "bone": name,
            "translation_distance": round(float(translation_delta), 8),
            "rotation_angle_degrees": round(float(rotation_degrees), 8),
            "scale_component_delta": round(float(scale_delta), 8)
        })

    same_names = base_names == outfit_names
    same_hierarchy = hierarchy(base) == hierarchy(outfit)
    tolerance_match = (
        maxima["translation_distance"] <= 1e-5
        and maxima["rotation_angle_degrees"] <= 1e-4
        and maxima["scale_component_delta"] <= 1e-5
    )

    return {
        "comparison_space": "world space (armature.matrix_world @ bone.matrix_local)",
        "same_bone_names": same_names,
        "same_hierarchy": same_hierarchy,
        "shared_bones": len(base_names & outfit_names),
        "base_only_bones": sorted(base_names - outfit_names),
        "outfit_only_bones": sorted(outfit_names - base_names),
        "maximum_differences": {
            key: round(float(value), 8) for key, value in maxima.items()
        },
        "rest_transforms_match_within_tolerance": tolerance_match,
        "tolerances": {
            "translation_distance": 1e-5,
            "rotation_angle_degrees": 1e-4,
            "scale_component_delta": 1e-5
        },
        "per_bone_world_transform_differences": per_bone
    }

def mesh_report(objects, source_root):
    records = []
    for obj in get_meshes(objects):
        group_names = {group.index: group.name for group in obj.vertex_groups}
        weighted_groups = set()
        weighted_vertices = 0

        for vertex in obj.data.vertices:
            assigned = [
                item for item in vertex.groups
                if item.weight > 0.0001
            ]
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
                        "exists": bool(resolved and resolved.exists())
                    })
            materials.append({
                "name": material.name,
                "textures": textures
            })

        world_location, world_rotation, world_scale = obj.matrix_world.decompose()
        bounds = [
            obj.matrix_world @ Vector(corner)
            for corner in obj.bound_box
        ]
        bounds_min = [
            min(point[index] for point in bounds) for index in range(3)
        ]
        bounds_max = [
            max(point[index] for point in bounds) for index in range(3)
        ]

        records.append({
            "object": obj.name,
            "data_block": obj.data.name,
            "parent": obj.parent.name if obj.parent else None,
            "world_location": [round(float(value), 8) for value in world_location],
            "world_rotation_euler_degrees": [
                round(float(value * 57.29577951308232), 8)
                for value in world_rotation.to_euler()
            ],
            "world_scale": [round(float(value), 8) for value in world_scale],
            "world_bounds_min": [round(float(value), 8) for value in bounds_min],
            "world_bounds_max": [round(float(value), 8) for value in bounds_max],
            "dimensions": [round(float(value), 8) for value in obj.dimensions],
            "vertices": len(obj.data.vertices),
            "polygons": len(obj.data.polygons),
            "weighted_vertices": weighted_vertices,
            "unweighted_vertices": len(obj.data.vertices) - weighted_vertices,
            "weighted_groups": sorted(
                name for name in weighted_groups if name
            ),
            "has_armature_modifier": any(
                modifier.type == "ARMATURE" for modifier in obj.modifiers
            ),
            "materials": materials
        })

    return records


def render_preview(objects, output_dir):
    """Render the imported base and outfit exactly as imported, without edits."""
    meshes = get_meshes(objects)
    points = [
        obj.matrix_world @ Vector(corner)
        for obj in meshes
        for corner in obj.bound_box
    ]
    if not points:
        return []

    low = Vector(tuple(min(point[i] for point in points) for i in range(3)))
    high = Vector(tuple(max(point[i] for point in points) for i in range(3)))
    center = (low + high) * 0.5
    dimensions = high - low
    span = max(dimensions.length, 1.0)

    # No imported animation assets or animation mannequins exist in this scene.
    # Do not alter any character or clothing object before rendering.
    scene = bpy.context.scene
    scene.frame_set(1)
    bpy.context.view_layer.update()

    bpy.ops.object.camera_add(location=center + Vector((0, -span * 3.0, 0)))
    camera = bpy.context.object
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = max(
        dimensions.z * 1.18,
        max(dimensions.x, dimensions.y) * 1.45,
        1.0
    )
    scene.camera = camera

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
        light.rotation_euler = (
            center - light.location
        ).to_track_quat("-Z", "Y").to_euler()

    available_engines = set(
        scene.render.bl_rna.properties["engine"].enum_items.keys()
    )
    preferred_engines = (
        "BLENDER_EEVEE_NEXT",
        "BLENDER_EEVEE",
        "BLENDER_WORKBENCH",
        "CYCLES"
    )
    scene.render.engine = next(
        (engine for engine in preferred_engines if engine in available_engines),
        None
    )
    if scene.render.engine is None:
        raise RuntimeError(
            "No supported Blender render engine is available: "
            + ", ".join(sorted(available_engines))
        )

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
        camera.rotation_euler = (
            center - camera.location
        ).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(
            output_dir / ("character_outfit_preview_" + name + ".png")
        )
        bpy.ops.render.render(write_still=True)
        generated.append(scene.render.filepath)

    return generated


def main():
    args = parse_args()
    base_path = Path(args.base).resolve()
    outfit_path = Path(args.outfit).resolve()
    output = Path(args.output).resolve()
    output.mkdir(parents=True, exist_ok=True)

    for path, label in (
        (base_path, "Base character"),
        (outfit_path, "Outfit")
    ):
        if not path.is_file():
            raise FileNotFoundError(label + " not found: " + str(path))

    clear_scene()

    # These are the ONLY two source assets imported by this script.
    import_asset(base_path)
    base_objects = list(bpy.context.scene.objects)
    base_rigs = get_armatures(base_objects)
    if not base_rigs:
        raise RuntimeError("Base character import contains no armature")

    import_asset(outfit_path)
    outfit_objects = [
        obj for obj in bpy.context.scene.objects
        if obj not in base_objects
    ]
    outfit_rigs = get_armatures(outfit_objects)
    if not outfit_rigs:
        raise RuntimeError("Outfit import contains no armature")

    base_rig = base_rigs[0]
    outfit_rig = outfit_rigs[0]
    structure = rest_pose_comparison(base_rig, outfit_rig)

    report = {
        "base_character": str(base_path),
        "outfit": str(outfit_path),
        "method": (
            "Read-only direct import of the SwarmLord base character and "
            "Quaternius outfit. No animation library, mannequin, retargeting, "
            "clothing edits, mesh edits, weight edits, transform edits, or "
            "skeleton edits."
        ),
        "structural_and_rest_pose_comparison": structure,
        "base_meshes": mesh_report(base_objects, base_path.parent),
        "outfit_meshes": mesh_report(outfit_objects, outfit_path.parent),
        "scene_source_objects": {
            "base_character_objects": [obj.name for obj in base_objects],
            "outfit_objects": [obj.name for obj in outfit_objects]
        }
    }

    json_path = output / "compatibility_audit.json"
    md_path = output / "compatibility_audit.md"
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    lines = [
        "# Quaternius outfit compatibility audit",
        "",
        f"- Base: `{base_path}`",
        f"- Outfit: `{outfit_path}`",
        "- Animation library: **not imported**",
        "- Mannequin: **not imported or used**",
        "- Clothing and character geometry: **unmodified**",
        "",
        "## Skeleton and rest pose",
        f"- Same bone names: **{structure['same_bone_names']}**",
        f"- Same hierarchy: **{structure['same_hierarchy']}**",
        f"- Shared bones: {structure['shared_bones']}",
        f"- Comparison space: {structure['comparison_space']}",
        f"- Maximum world translation difference: "
        f"{structure['maximum_differences']['translation_distance']}",
        f"- Maximum world rotation difference (degrees): "
        f"{structure['maximum_differences']['rotation_angle_degrees']}",
        f"- Maximum world scale-component difference: "
        f"{structure['maximum_differences']['scale_component_delta']}",
        f"- World rest transforms within tolerance: "
        f"**{structure['rest_transforms_match_within_tolerance']}**",
        "",
        "## Outfit meshes"
    ]

    for mesh in report["outfit_meshes"]:
        lines.append(
            f"- {mesh['object']}: {mesh['vertices']} vertices; "
            f"{mesh['weighted_vertices']} weighted; "
            f"{mesh['unweighted_vertices']} unweighted; "
            f"armature modifier: {mesh['has_armature_modifier']}"
        )

    md_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    if args.render:
        preview_files = render_preview(
            base_objects + outfit_objects,
            output
        )
        for preview_file in preview_files:
            print("Preview image:", preview_file)

    print("JSON report:", json_path)
    print("Markdown report:", md_path)
    print(
        "Rest pose comparison:",
        json.dumps({
            key: value
            for key, value in structure.items()
            if key != "per_bone_world_transform_differences"
        }, indent=2)
    )


if __name__ == "__main__":
    main()
