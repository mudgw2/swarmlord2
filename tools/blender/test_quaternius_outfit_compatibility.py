#!/usr/bin/env python3
"""
Quaternius Universal Base Character outfit compatibility audit.

Run with Blender 5.x:
  blender -b --python tools/blender/test_quaternius_outfit_compatibility.py -- \
    --base public/assets/models/races/Human_Male.glb \
    --outfit "model_samples/quaternius/Exports/glTF (Godot-Unreal)/Outfits/Male_Peasant.gltf"

The script is read-only with respect to source assets. Reports and renders are
written under reports/quaternius_compatibility/.
It does not retarget, rename, modify, or replace any skeleton.
"""
import bpy
import sys
import json
import math
import argparse
from pathlib import Path
from mathutils import Vector

def arguments():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", required=True, help="Existing Universal Base Character GLB/FBX")
    parser.add_argument("--outfit", default="model_samples/quaternius/Exports/glTF (Godot-Unreal)/Outfits/Male_Peasant.gltf")
    parser.add_argument("--output", default="reports/quaternius_compatibility")
    parser.add_argument("--render", action="store_true", help="Render a combined preview PNG")
    return parser.parse_args(argv)

def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        pass

def import_asset(path):
    ext = path.suffix.lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(path))
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(path), automatic_bone_orientation=False)
    else:
        raise RuntimeError("Unsupported asset format: " + ext)

def armature_data(objects):
    result = []
    for obj in objects:
        if obj.type != "ARMATURE":
            continue
        bones = obj.data.bones
        names = set(bones.keys())
        hierarchy = sorted((b.name, b.parent.name if b.parent else None) for b in bones)
        result.append({
            "object": obj.name,
            "bone_count": len(bones),
            "bone_names": sorted(names),
            "hierarchy": hierarchy,
            "dimensions": [round(float(v), 5) for v in obj.dimensions],
            "location": [round(float(v), 5) for v in obj.location],
        })
    return result

def mesh_data(objects, source_label, root):
    records = []
    for obj in objects:
        if obj.type != "MESH":
            continue
        groups = {g.index: g.name for g in obj.vertex_groups}
        weighted_groups = set()
        weighted_vertices = 0
        if obj.data.vertices:
            for vertex in obj.data.vertices:
                used = False
                for assignment in vertex.groups:
                    if assignment.weight > 0.0001:
                        weighted_groups.add(groups.get(assignment.group, ""))
                        used = True
                if used:
                    weighted_vertices += 1
        material_records = []
        for mat in obj.data.materials:
            if not mat:
                continue
            textures = []
            if mat.use_nodes and mat.node_tree:
                for node in mat.node_tree.nodes:
                    if node.type == "TEX_IMAGE" and node.image:
                        raw = node.image.filepath
                        resolved = Path(bpy.path.abspath(raw))
                        textures.append({
                            "image": node.image.name,
                            "path": raw,
                            "exists": resolved.exists() if raw else False,
                        })
            material_records.append({"name": mat.name, "textures": textures})
        world_corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
        mins = [min(v[i] for v in world_corners) for i in range(3)]
        maxs = [max(v[i] for v in world_corners) for i in range(3)]
        records.append({
            "source": source_label,
            "object": obj.name,
            "vertices": len(obj.data.vertices),
            "polygons": len(obj.data.polygons),
            "triangles": sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons),
            "vertex_group_count": len(obj.vertex_groups),
            "weighted_group_names": sorted(n for n in weighted_groups if n),
            "weighted_vertex_count": weighted_vertices,
            "bounds_min": [round(float(v), 5) for v in mins],
            "bounds_max": [round(float(v), 5) for v in maxs],
            "materials": material_records,
        })
    return records

def configure_preview(objects, output_file):
    meshes = [o for o in objects if o.type == "MESH"]
    if not meshes:
        return False
    points = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = Vector((min(p.x for p in points), min(p.y for p in points), min(p.z for p in points)))
    hi = Vector((max(p.x for p in points), max(p.y for p in points), max(p.z for p in points)))
    center = (lo + hi) * 0.5
    span = max((hi - lo).length, 1.0)
    bpy.ops.object.camera_add(location=center + Vector((span * 1.8, -span * 2.8, span * 1.1)))
    camera = bpy.context.object
    direction = center - camera.location
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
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
        light.rotation_euler = (center - light.location).to_track_quat("-Z", "Y").to_euler()
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 1100
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(output_file)
    scene.world.color = (0.08, 0.08, 0.08)
    scene.render.film_transparent = False
    bpy.ops.render.render(write_still=True)
    return True

def main():
    args = arguments()
    base_path = Path(args.base).resolve()
    outfit_path = Path(args.outfit).resolve()
    output = Path(args.output).resolve()
    output.mkdir(parents=True, exist_ok=True)
    if not base_path.is_file():
        raise FileNotFoundError("Base character not found: " + str(base_path))
    if not outfit_path.is_file():
        raise FileNotFoundError("Outfit not found: " + str(outfit_path))

    clear_scene()
    import_asset(base_path)
    base_objects = list(bpy.context.scene.objects)
    base_armatures = armature_data(base_objects)
    base_meshes = mesh_data(base_objects, "base_character", base_path.parent)

    bpy.ops.object.select_all(action="DESELECT")
    import_asset(outfit_path)
    all_objects = list(bpy.context.scene.objects)
    outfit_objects = [o for o in all_objects if o not in base_objects]
    outfit_armatures = armature_data(outfit_objects)
    outfit_meshes = mesh_data(outfit_objects, "outfit", outfit_path.parent)

    comparisons = []
    for base in base_armatures:
        for outfit in outfit_armatures:
            base_names, outfit_names = set(base["bone_names"]), set(outfit["bone_names"])
            base_hierarchy, outfit_hierarchy = set(map(tuple, base["hierarchy"])), set(map(tuple, outfit["hierarchy"]))
            comparisons.append({
                "base_armature": base["object"],
                "outfit_armature": outfit["object"],
                "same_bone_names": base_names == outfit_names,
                "same_hierarchy": base_hierarchy == outfit_hierarchy,
                "shared_bones": len(base_names & outfit_names),
                "base_only_bones": sorted(base_names - outfit_names),
                "outfit_only_bones": sorted(outfit_names - base_names),
                "base_hierarchy_only": sorted(map(list, base_hierarchy - outfit_hierarchy)),
                "outfit_hierarchy_only": sorted(map(list, outfit_hierarchy - base_hierarchy)),
            })

    report = {
        "base_character": str(base_path),
        "outfit": str(outfit_path),
        "method": "Direct source import and structural comparison; no retargeting or skeleton edits.",
        "base_armatures": base_armatures,
        "outfit_armatures": outfit_armatures,
        "armature_comparisons": comparisons,
        "base_meshes": base_meshes,
        "outfit_meshes": outfit_meshes,
        "animation_actions_present": sorted(a.name for a in bpy.data.actions),
        "limitations": [
            "Matching bone names and parent hierarchy do not alone prove identical bind pose or animation behavior.",
            "Review the rendered preview for alignment and deformation; run the existing animation on the outfit before approving runtime integration.",
            "Texture existence is checked relative to the imported image paths; external texture packing is not performed.",
        ],
    }
    report_path = output / "male_peasant_compatibility.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    lines = [
        "# Quaternius outfit compatibility test",
        "",
        f"- Base: `{base_path}`",
        f"- Outfit: `{outfit_path}`",
        "- Method: direct import; no retargeting or skeleton edits.",
        "",
        "## Armature comparison",
    ]
    if not comparisons:
        lines.append("No armature pair was found. Check the selected source files.")
    for item in comparisons:
        lines.extend([
            f"- Base `{item['base_armature']}` / outfit `{item['outfit_armature']}`",
            f"  - Same bone names: **{item['same_bone_names']}**",
            f"  - Same parent hierarchy: **{item['same_hierarchy']}**",
            f"  - Shared bones: {item['shared_bones']}",
        ])
    lines.extend(["", "## Outfit meshes"])
    for mesh in outfit_meshes:
        lines.append(f"- {mesh['object']}: {mesh['vertices']} vertices, {mesh['polygons']} polygons, {mesh['weighted_vertex_count']} weighted vertices, {len(mesh['weighted_group_names'])} weighted groups")
    lines.extend(["", "## Review notes"])
    lines.extend("- " + note for note in report["limitations"])
    (output / "male_peasant_compatibility.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

    if args.render:
        preview = output / "male_peasant_combined_preview.png"
        configure_preview(all_objects, preview)
        print("Preview:", preview)
    print("JSON report:", report_path)
    print("Markdown report:", output / "male_peasant_compatibility.md")
    print("Armature comparisons:", json.dumps(comparisons, indent=2))

if __name__ == "__main__":
    main()
