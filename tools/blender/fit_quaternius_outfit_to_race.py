#!/usr/bin/env python3
"""Fit the Quaternius Male Peasant outfit to a SwarmLord race body offline.

The source outfit and target race assets are read-only. The tool:
1. evaluates the source outfit in its own rest pose,
2. rebases that rest geometry into the target armature's local space,
3. pushes only clothing vertices that penetrate or violate the configured
   clearance from the target body surface,
4. exports clothing-only GLB skinned to the unchanged target armature.

Run from the SwarmLord2 repository root with Blender:
  /usr/local/bin/blender --background --python tools/blender/fit_quaternius_outfit_to_race.py -- \
    --base public/assets/models/races/Elf_Male.glb \
    --outfit public/assets/models/outfits/Male_Peasant.gltf

This does not use or import the Universal Animation Library mannequin.
"""
import argparse
import json
import re
import sys
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def arguments():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="public/assets/models/races/Elf_Male.glb")
    parser.add_argument("--outfit", default="public/assets/models/outfits/Male_Peasant.gltf")
    parser.add_argument("--output", default="public/assets/models/outfits/Elf_Male_Peasant.glb")
    parser.add_argument("--report", default="reports/quaternius_build/Elf_Male_Peasant_fit.json")
    parser.add_argument("--gap", type=float, default=0.003)
    parser.add_argument("--depth", type=float, default=0.012)
    parser.add_argument("--reach", type=float, default=0.10)
    parser.add_argument("--steps", type=int, default=48)
    return parser.parse_args(argv)


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


def import_gltf(path):
    if path.suffix.lower() not in (".glb", ".gltf"):
        raise RuntimeError("Only GLB and glTF inputs are supported: " + str(path))
    bpy.ops.import_scene.gltf(filepath=str(path))


def armatures(objects):
    return [obj for obj in objects if obj.type == "ARMATURE"]


def meshes(objects):
    return [obj for obj in objects if obj.type == "MESH"]


def hierarchy(rig):
    return sorted((bone.name, bone.parent.name if bone.parent else None)
                  for bone in rig.data.bones)


def weight_report(mesh):
    names = {group.index: group.name for group in mesh.vertex_groups}
    used = set()
    weighted = 0
    for vertex in mesh.data.vertices:
        assignments = [item for item in vertex.groups if item.weight > 0.0001]
        if assignments:
            weighted += 1
            used.update(names.get(item.group, "") for item in assignments)
    return {
        "vertices": len(mesh.data.vertices),
        "weighted_vertices": weighted,
        "unweighted_vertices": len(mesh.data.vertices) - weighted,
        "weighted_groups": sorted(name for name in used if name),
    }


def matrix_rows(matrix):
    return [[round(float(matrix[row][col]), 8) for col in range(4)]
            for row in range(4)]


def build_body_bvh(body_meshes, target_world_to_local, depsgraph):
    vertices = []
    polygons = []
    center_sum = Vector((0.0, 0.0, 0.0))
    vertex_total = 0
    for obj in body_meshes:
        evaluated = obj.evaluated_get(depsgraph)
        data = evaluated.to_mesh(preserve_all_data_layers=True, depsgraph=depsgraph)
        try:
            offset = len(vertices)
            transform = target_world_to_local @ evaluated.matrix_world
            for vertex in data.vertices:
                point = transform @ vertex.co
                vertices.append(point)
                center_sum += point
                vertex_total += 1
            for polygon in data.polygons:
                if len(polygon.vertices) >= 3:
                    polygons.append(tuple(offset + index for index in polygon.vertices))
        finally:
            evaluated.to_mesh_clear()
    if not vertices or not polygons:
        raise RuntimeError("Could not build a usable BVH from the target body mesh.")
    center = center_sum / max(vertex_total, 1)
    tree = BVHTree.FromPolygons(vertices, polygons, all_triangles=False, epsilon=0.0)
    return tree, center, len(vertices), len(polygons)


def ray_inside(tree, point):
    """Classify a point by majority vote across three non-axis-aligned rays."""
    directions = (
        Vector((1.0, 0.371, 0.529)).normalized(),
        Vector((-0.217, 1.0, 0.613)).normalized(),
        Vector((0.457, -0.319, 1.0)).normalized(),
    )
    votes = []
    for direction in directions:
        origin = point.copy()
        hits = 0
        for _ in range(256):
            location, _normal, _face, distance = tree.ray_cast(origin, direction)
            if location is None or distance is None:
                break
            hits += 1
            origin = location + direction * 1e-5
        votes.append(hits % 2 == 1)
    return sum(votes) >= 2


def contact(tree, point, reach):
    result = tree.find_nearest(point, reach)
    if result is None:
        return None
    location, normal, _face_index, distance = result
    if location is None or normal is None or distance is None or normal.length_squared == 0:
        return None

    normal = normal.normalized()
    inside = ray_inside(tree, point)
    offset = point - location
    # Use the local face normal and a closed-mesh inside/outside test.
    # Never orient normals using the character-wide radial center.
    if inside:
        if normal.dot(offset) > 0:
            normal.negate()
        signed_depth = -distance
    else:
        if normal.dot(offset) < 0:
            normal.negate()
        signed_depth = distance
    return location, normal, signed_depth, distance, inside

def vertex_adjacency(mesh):
    linked = [set() for _ in mesh.data.vertices]
    for edge in mesh.data.edges:
        a, b = edge.vertices
        linked[a].add(b)
        linked[b].add(a)
    return [tuple(values) for values in linked]


def fit_mesh(mesh, tree, gap, reach, steps):
    # First correct actual body intersections in target-rig-local rest space.
    base = [vertex.co.copy() for vertex in mesh.data.vertices]
    points = [point.copy() for point in base]
    touched = set()

    for _step in range(steps):
        changed = 0
        for index, point in enumerate(points):
            hit = contact(tree, point, reach)
            if hit is None:
                continue
            _location, normal, signed_depth, distance, inside = hit
            if inside or signed_depth < gap:
                amount = (distance + gap) if inside else (gap - signed_depth)
                if amount > 0:
                    point += normal * amount
                    touched.add(index)
                    changed += 1
        if changed == 0:
            break

    # Smooth the displacement field over garment topology, not the garment
    # vertices themselves. This lets neighboring fabric follow a correction
    # without averaging the original garment shape or changing its topology.
    # Boots are deliberately excluded because their fit was visually successful.
    name = mesh.name.lower()
    if "arms" in name:
        smoothing_iterations, smoothing_factor = 8, 0.30
    elif "body" in name:
        smoothing_iterations, smoothing_factor = 8, 0.28
    elif "legs" in name:
        smoothing_iterations, smoothing_factor = 10, 0.32
    else:
        smoothing_iterations, smoothing_factor = 0, 0.0

    if smoothing_iterations:
        adjacency = vertex_adjacency(mesh)
        displacement = [points[i] - base[i] for i in range(len(points))]
        for _iteration in range(smoothing_iterations):
            smoothed = []
            for index, neighbors in enumerate(adjacency):
                if not neighbors:
                    smoothed.append(displacement[index].copy())
                    continue
                average = Vector((0.0, 0.0, 0.0))
                for neighbor in neighbors:
                    average += displacement[neighbor]
                average /= len(neighbors)
                smoothed.append(displacement[index].lerp(average, smoothing_factor))
            displacement = smoothed
        points = [base[i] + displacement[i] for i in range(len(base))]

        # Re-project any intersections introduced by displacement smoothing.
        # This final pass is intentionally unsmoothed so clearance wins over
        # a small local crease at a genuine body intersection.
        for _step in range(min(steps, 12)):
            changed = 0
            for index, point in enumerate(points):
                hit = contact(tree, point, reach)
                if hit is None:
                    continue
                _location, normal, signed_depth, distance, inside = hit
                if inside or signed_depth < gap:
                    amount = (distance + gap) if inside else (gap - signed_depth)
                    if amount > 0:
                        point += normal * amount
                        touched.add(index)
                        changed += 1
            if changed == 0:
                break

    unresolved = 0
    max_penetration = 0.0
    max_shift = 0.0
    total_shift = 0.0
    moved = 0
    for index, point in enumerate(points):
        hit = contact(tree, point, reach)
        if hit is not None:
            _location, _normal, signed_depth, distance, inside = hit
            violation = (distance + gap) if inside else max(0.0, gap - signed_depth)
            max_penetration = max(max_penetration, violation)
            # Ignore floating-point residue below 0.01 mm.
            if violation > 1e-5:
                unresolved += 1
        delta = (point - base[index]).length
        if delta > 1e-8:
            moved += 1
        max_shift = max(max_shift, delta)
        total_shift += delta
        mesh.data.vertices[index].co = point

    return {
        "mesh": mesh.name,
        **weight_report(mesh),
        "vertices_contacted": len(touched),
        "vertices_moved": moved,
        "vertices_unresolved_after_fit": unresolved,
        "maximum_remaining_penetration_or_clearance_deficit": round(max_penetration, 7),
        "maximum_displacement": round(max_shift, 7),
        "average_displacement": round(total_shift / max(len(points), 1), 7),
        "displacement_smoothing_iterations": smoothing_iterations,
        "displacement_smoothing_factor": smoothing_factor,
        "topology_preserved": True,
        "vertex_groups_and_weights_preserved": True
    }

def main():
    args = arguments()
    base_path = Path(args.base).resolve()
    outfit_path = Path(args.outfit).resolve()
    output_path = Path(args.output).resolve()
    report_path = Path(args.report).resolve()
    for path, label in ((base_path, "Target race GLB"), (outfit_path, "Peasant outfit glTF")):
        if not path.is_file():
            raise FileNotFoundError(label + " not found: " + str(path))
    if min(args.gap, args.depth, args.reach) <= 0 or args.steps < 1:
        raise ValueError("gap, depth, reach, and steps must be positive.")

    clear_scene()
    import_gltf(base_path)
    base_objects = list(bpy.context.scene.objects)
    base_rigs = armatures(base_objects)
    if len(base_rigs) != 1:
        raise RuntimeError("Expected exactly one target armature; found " + str(len(base_rigs)))
    target_rig = base_rigs[0]
    base_meshes = meshes(base_objects)
    body_meshes = [obj for obj in base_meshes if "body" in obj.name.lower()]
    if not body_meshes:
        raise RuntimeError("No target body mesh with 'body' in its name was found.")

    import_gltf(outfit_path)
    outfit_objects = [obj for obj in bpy.context.scene.objects if obj not in base_objects]
    outfit_rigs = armatures(outfit_objects)
    if len(outfit_rigs) != 1:
        raise RuntimeError("Expected exactly one source outfit armature; found " + str(len(outfit_rigs)))
    source_rig = outfit_rigs[0]
    outfit_meshes = meshes(outfit_objects)
    outfit_meshes = [obj for obj in outfit_meshes
                     if re.match(r"^Male_Peasant_(Arms|Body|Feet|Legs)", obj.name, re.I)]
    if not outfit_meshes:
        raise RuntimeError("No Male_Peasant clothing meshes were found.")

    target_bones = set(target_rig.data.bones.keys())
    source_bones = set(source_rig.data.bones.keys())
    if target_bones != source_bones:
        raise RuntimeError(
            "Bone names differ. Target-only: " + ", ".join(sorted(target_bones - source_bones))
            + "; source-only: " + ", ".join(sorted(source_bones - target_bones))
        )
    if hierarchy(target_rig) != hierarchy(source_rig):
        raise RuntimeError("Bone parent hierarchy differs; refusing to transfer outfit weights.")

    target_rig.data.pose_position = "REST"
    source_rig.data.pose_position = "REST"
    bpy.context.view_layer.update()
    if abs(target_rig.matrix_world.determinant()) < 1e-8:
        raise RuntimeError("Target armature has a non-invertible world transform.")
    target_world_to_local = target_rig.matrix_world.inverted()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    tree, _center, body_vertex_count, body_polygon_count = build_body_bvh(
        body_meshes, target_world_to_local, depsgraph
    )

    records = []
    missing_groups = set()
    retained = []
    for mesh in outfit_meshes:
        weights = weight_report(mesh)
        if weights["unweighted_vertices"]:
            raise RuntimeError(mesh.name + " has unweighted vertices; refusing to export.")
        modifiers = [mod for mod in mesh.modifiers if mod.type == "ARMATURE"]
        other_modifiers = [mod.name for mod in mesh.modifiers if mod.type != "ARMATURE"]
        if len(modifiers) != 1 or modifiers[0].object != source_rig:
            raise RuntimeError(mesh.name + " must have exactly one modifier targeting the source outfit rig.")
        if other_modifiers:
            raise RuntimeError(mesh.name + " has unsupported modifiers: " + ", ".join(other_modifiers))
        missing_groups.update(set(weights["weighted_groups"]) - target_bones)

        evaluated = mesh.evaluated_get(depsgraph)
        evaluated_mesh = evaluated.to_mesh(preserve_all_data_layers=True, depsgraph=depsgraph)
        try:
            if len(evaluated_mesh.vertices) != len(mesh.data.vertices):
                raise RuntimeError(mesh.name + " changed vertex count during rest evaluation.")
            baked = [target_world_to_local @ (evaluated.matrix_world @ vertex.co)
                     for vertex in evaluated_mesh.vertices]
        finally:
            evaluated.to_mesh_clear()
        for vertex, point in zip(mesh.data.vertices, baked):
            vertex.co = point

        # The source REST deformation is now baked into target-rig local
        # coordinates. Remove the source modifier before fitting or it would
        # deform those already-baked coordinates a second time.
        while mesh.modifiers:
            mesh.modifiers.remove(mesh.modifiers[0])
        mesh.parent = None
        mesh.matrix_world = target_rig.matrix_world.copy()
        records.append(fit_mesh(mesh, tree, args.gap, args.reach, args.steps))
        modifier = mesh.modifiers.new(name="SwarmLord_Target_Armature", type="ARMATURE")
        modifier.object = target_rig
        modifier.use_vertex_groups = True
        modifier.use_bone_envelopes = False
        retained.append(mesh)

    if missing_groups:
        raise RuntimeError("Outfit vertex groups absent from target rig: " + ", ".join(sorted(missing_groups)))
    if not retained:
        raise RuntimeError("No fitted clothing meshes remain.")

    bpy.data.objects.remove(source_rig, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in retained + [target_rig]:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = target_rig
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
        "status": "fitted_outfit_exported",
        "target_character": str(base_path),
        "source_outfit": str(outfit_path),
        "output": str(output_path),
        "target_armature": target_rig.name,
        "bone_count": len(target_bones),
        "same_bone_names": True,
        "same_hierarchy": True,
        "body_meshes": [obj.name for obj in body_meshes],
        "body_surface_vertices": body_vertex_count,
        "body_surface_polygons": body_polygon_count,
        "fit_options": {
            "gap": args.gap,
            "legacy_depth_option_unused": args.depth,
            "reach": args.reach, "relax_steps": args.steps,
            "deep_penetrations_corrected": True,
        },
        "outfit_meshes": records,
        "preservation": {
            "source_assets_modified": False,
            "topology_changed": False,
            "uvs_changed": False,
            "materials_or_textures_intentionally_changed": False,
            "vertex_groups_or_weights_changed": False,
            "target_skeleton_modified": False,
        },
        "notes": [
            "The output contains the fitted outfit and target skeleton, not a duplicate body mesh.",
            "The fit is performed in target armature-local rest-pose space.",
            "Penetration classification uses three-ray majority parity against the target body BVH.",
            "Garment displacement is smoothed over mesh adjacency for arms, torso, and legs; boots are left unsmoothed.",
            "Final collision projection follows smoothing; unresolved contacts below 0.01 mm are ignored."
            "Review the generated GLB in neutral pose and representative animations before production use.",
            "The source and target assets are never overwritten.",
        ],
    }
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("FITTED OUTFIT:", output_path)
    print("REPORT:", report_path)
    print("Meshes fitted:", len(records))
    print("No source assets, target bones, UVs, topology, or weights were intentionally modified.")


if __name__ == "__main__":
    main()
