import bpy
import json
import math
import os
import sys
from collections import deque
from mathutils import Vector

"""
Create experimental Human variants from the existing SwarmLord Elf models.

Only intentional geometry changes:
- Remove the separate horns mesh object (male and female source files).
- Shorten the two integrated ear islands on each side of the body mesh.

The script preserves the original Elf source files, armature, bone hierarchy,
vertex groups, weights, materials, hair, eyes, and all non-ear body vertices.
It never imports the Universal Animation Library or any mannequin.

This is an experimental first pass. Outputs are TEST assets and must be
visually inspected before being considered for runtime use.
"""

def arg_value(name, default):
    if "--" not in sys.argv:
        return default
    args = sys.argv[sys.argv.index("--") + 1:]
    for i, value in enumerate(args):
        if value == name and i + 1 < len(args):
            return args[i + 1]
    return default


ROOT = os.path.abspath(arg_value(
    "--root",
    os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
))
SOURCE_DIR = os.path.join(ROOT, "public", "assets", "models", "races")
OUTPUT_DIR = os.path.join(ROOT, "public", "assets", "models", "races")
REPORT_DIR = os.path.join(ROOT, "reports", "character_humanization", "candidates")
EAR_MIDPOINT_WIDTH_FACTOR = 0.46
EAR_EDGE_WIDTH_FACTOR = 0.10
EAR_PROFILE_POWER = 1.00
EAR_VERTICAL_SCALE = 0.50
EAR_OUTER_CAP_COMPRESSION = 0.48
EXPECTED_BONE_COUNT = 65

CHARACTERS = {
    "male": {
        "source": os.path.join(SOURCE_DIR, "Elf_Male.glb"),
        "output": os.path.join(OUTPUT_DIR, "Human_Male_ElfBased_TEST.glb"),
        "report": os.path.join(REPORT_DIR, "Human_Male_ElfBased_TEST.json"),
        "body_suffix": "_Body",
    },
    "female": {
        "source": os.path.join(SOURCE_DIR, "Elf_Female.glb"),
        "output": os.path.join(OUTPUT_DIR, "Human_Female_ElfBased_TEST.glb"),
        "report": os.path.join(REPORT_DIR, "Human_Female_ElfBased_TEST.json"),
        "body_suffix": "_Body",
    },
}


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for collection in (
        bpy.data.meshes, bpy.data.armatures, bpy.data.materials,
        bpy.data.images, bpy.data.actions, bpy.data.cameras, bpy.data.lights
    ):
        for block in list(collection):
            if block.users == 0:
                collection.remove(block)


def component_vertex_sets(mesh):
    adjacency = [[] for _ in mesh.vertices]
    for edge in mesh.edges:
        a, b = edge.vertices
        adjacency[a].append(b)
        adjacency[b].append(a)

    visited = set()
    components = []
    for start in range(len(mesh.vertices)):
        if start in visited:
            continue
        queue = deque([start])
        visited.add(start)
        indices = []
        while queue:
            current = queue.popleft()
            indices.append(current)
            for neighbor in adjacency[current]:
                if neighbor not in visited:
                    visited.add(neighbor)
                    queue.append(neighbor)
        components.append(indices)
    return components


def component_summary(mesh, indices):
    coords = [mesh.vertices[index].co for index in indices]
    minimum = [min(float(v[axis]) for v in coords) for axis in range(3)]
    maximum = [max(float(v[axis]) for v in coords) for axis in range(3)]
    return {
        "indices": indices,
        "vertex_count": len(indices),
        "bounds_min": minimum,
        "bounds_max": maximum,
        "center": [(minimum[i] + maximum[i]) * 0.5 for i in range(3)],
        "dimensions": [maximum[i] - minimum[i] for i in range(3)],
    }


def identify_ear_islands(body):
    components = [
        component_summary(body.data, indices)
        for indices in component_vertex_sets(body.data)
    ]

    # The source audit found two disconnected surface islands per ear.
    # Their local bounds are narrow, lateral to the skull, and within the
    # head's vertical range. Strict counts and bilateral checks prevent
    # accidental edits to the face, eyes, or unrelated body components.
    candidates = []
    for component in components:
        x_min, y_min, z_min = component["bounds_min"]
        x_max, y_max, z_max = component["bounds_max"]
        center_x, center_y, center_z = component["center"]
        count = component["vertex_count"]
        if (
            35 <= count <= 100
            and 0.055 <= abs(center_x) <= 0.17
            and 1.48 <= center_z <= 1.80
            and 0.055 <= component["dimensions"][0] <= 0.105
            and z_max - z_min <= 0.12
        ):
            candidates.append(component)

    positive = [c for c in candidates if c["center"][0] > 0]
    negative = [c for c in candidates if c["center"][0] < 0]
    if len(positive) != 2 or len(negative) != 2:
        raise RuntimeError(
            "Ear topology guard failed: expected exactly two candidate "
            "surface islands on each side; found right={} left={}. "
            "No geometry was edited and no output was exported.".format(
                len(positive), len(negative)
            )
        )

    # Verify bilateral correspondence by matching island vertex counts.
    if sorted(c["vertex_count"] for c in positive) != sorted(
        c["vertex_count"] for c in negative
    ):
        raise RuntimeError(
            "Ear topology guard failed: left/right island counts do not "
            "match. No geometry was edited and no output was exported."
        )

    return positive + negative


def bone_signature(armature):
    return [
        (
            bone.name,
            bone.parent.name if bone.parent else None,
            bool(bone.use_deform),
        )
        for bone in armature.data.bones
    ]


def process_character(label, config):
    clear_scene()
    source = config["source"]
    output = config["output"]
    report_path = config["report"]

    if not os.path.isfile(source):
        raise FileNotFoundError("Missing source GLB: " + source)

    bpy.ops.import_scene.gltf(filepath=source)
    bpy.context.view_layer.update()

    armatures = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    if len(armatures) != 1:
        raise RuntimeError(
            "{} source must contain exactly one armature; found {}".format(
                label, len(armatures)
            )
        )
    armature = armatures[0]
    if len(armature.data.bones) != EXPECTED_BONE_COUNT:
        raise RuntimeError(
            "{} source bone count changed: expected {}, found {}".format(
                label, EXPECTED_BONE_COUNT, len(armature.data.bones)
            )
        )
    original_bones = bone_signature(armature)

    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    body = next(
        (obj for obj in meshes if obj.name.endswith(config["body_suffix"])),
        None
    )
    if body is None:
        raise RuntimeError("{} body mesh was not found".format(label))

    ear_islands = identify_ear_islands(body)
    original_vertex_count = len(body.data.vertices)
    original_polygon_count = len(body.data.polygons)
    original_groups = [group.name for group in body.vertex_groups]
    original_materials = [
        material.name if material else None for material in body.data.materials
    ]

    edited_components = []
    for component in ear_islands:
        side = 1.0 if component["center"][0] > 0 else -1.0
        anchor_x = side * 0.060
        original_center_z = component["center"][2]
        original_outer_x = max(
            abs(component["bounds_min"][0]),
            abs(component["bounds_max"][0])
        )
        original_length = original_outer_x - abs(anchor_x)
        if original_length <= 0:
            raise RuntimeError("Invalid ear island extent; export aborted.")

        # Rebuild the ear silhouette as a compact oval rather than merely
        # narrowing the original pointed Elf outline. The ear root stays in
        # place, while the upper/lower extent contracts around the original
        # center and lateral projection tapers sharply at both ends.
        shape_keys = body.data.shape_keys
        if shape_keys is None or "Basis" not in shape_keys.key_blocks:
            raise RuntimeError(
                "{} body is expected to contain a Basis shape key; "
                "refusing to edit an unverified mesh.".format(label)
            )

        basis = shape_keys.key_blocks["Basis"]
        z_min = component["bounds_min"][2]
        z_max = component["bounds_max"][2]
        z_span = z_max - z_min
        if z_span <= 1e-6:
            raise RuntimeError("Invalid ear vertical span; export aborted.")

        for vertex_index in component["indices"]:
            original = basis.data[vertex_index].co.copy()
            vertical_t = max(0.0, min(1.0, (original.z - z_min) / z_span))
            oval_profile = max(0.0, math.sin(math.pi * vertical_t)) ** EAR_PROFILE_POWER
            lateral_factor = (
                EAR_EDGE_WIDTH_FACTOR
                + (EAR_MIDPOINT_WIDTH_FACTOR - EAR_EDGE_WIDTH_FACTOR) * oval_profile
            )
            original_outward = max(0.0, abs(original.x) - abs(anchor_x))
            target_x = anchor_x + side * original_outward * lateral_factor
            # Round the outward ear tip by progressively compressing
            # its vertical profile as vertices move away from the skull.
            # This changes the silhouette at the outer cap instead of only
            # scaling the whole pointed ear toward the head.
            outward_t = max(
                0.0,
                min(1.0, original_outward / original_length)
            )
            outer_cap_factor = 1.0 - (
                EAR_OUTER_CAP_COMPRESSION * (outward_t ** 2)
            )
            target_z = original_center_z + (
                original.z - original_center_z
            ) * EAR_VERTICAL_SCALE * outer_cap_factor
            displacement = Vector((
                target_x - original.x,
                0.0,
                target_z - original.z,
            ))

            # Apply identical absolute displacement to Basis and every morph
            # target so GLB export cannot restore the original pointed ears.
            for key_block in shape_keys.key_blocks:
                key_block.data[vertex_index].co += displacement

        basis_coords = [basis.data[index].co for index in component["indices"]]
        after_min = [min(float(v[axis]) for v in basis_coords) for axis in range(3)]
        after_max = [max(float(v[axis]) for v in basis_coords) for axis in range(3)]
        edited_components.append({
            "side": "right" if side > 0 else "left",
            "vertex_count": component["vertex_count"],
            "bounds_before": {
                "min": component["bounds_min"],
                "max": component["bounds_max"],
            },
            "bounds_after": {"min": after_min, "max": after_max},
            "midpoint_lateral_factor": EAR_MIDPOINT_WIDTH_FACTOR,
            "top_bottom_lateral_factor": EAR_EDGE_WIDTH_FACTOR,
            "profile_power": EAR_PROFILE_POWER,
            "vertical_scale": EAR_VERTICAL_SCALE,
            "outer_cap_compression": EAR_OUTER_CAP_COMPRESSION,
            "tip_profile": "Rounded outer-cap remap: vertical profile progressively compresses toward the outermost ear tip, retaining the root attachment and inner-ear detail.",
            "anchor_x": anchor_x,
            "center_z": original_center_z,
        })

    body.data.update()
    for polygon in body.data.polygons:
        polygon.use_smooth = polygon.use_smooth

    # Remove only the separate horns object. Do not delete or edit other
    # meshes, including the body, hair, or eyes.
    horn_objects = [
        obj for obj in meshes
        if "horn" in obj.name.lower() or "antler" in obj.name.lower()
    ]
    if len(horn_objects) != 1:
        raise RuntimeError(
            "{} expected exactly one separate horns object; found {}. "
            "No export performed.".format(label, len(horn_objects))
        )
    removed_horn_names = [obj.name for obj in horn_objects]
    for obj in horn_objects:
        bpy.data.objects.remove(obj, do_unlink=True)

    bpy.context.view_layer.update()
    if bone_signature(armature) != original_bones:
        raise RuntimeError("Bone hierarchy changed unexpectedly; export aborted.")
    if len(body.data.vertices) != original_vertex_count:
        raise RuntimeError("Body vertex count changed unexpectedly; export aborted.")
    if len(body.data.polygons) != original_polygon_count:
        raise RuntimeError("Body polygon count changed unexpectedly; export aborted.")
    if [group.name for group in body.vertex_groups] != original_groups:
        raise RuntimeError("Body vertex groups changed unexpectedly; export aborted.")
    if [
        material.name if material else None for material in body.data.materials
    ] != original_materials:
        raise RuntimeError("Body materials changed unexpectedly; export aborted.")

    os.makedirs(os.path.dirname(output), exist_ok=True)
    os.makedirs(os.path.dirname(report_path), exist_ok=True)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.context.scene.objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = armature

    bpy.ops.export_scene.gltf(
        filepath=output,
        export_format="GLB",
        use_selection=False,
        export_animations=True,
        export_skins=True,
        export_morph=True,
        export_materials="EXPORT",
    )

    report = {
        "status": "test_candidate_exported",
        "gender": label,
        "source": os.path.relpath(source, ROOT),
        "output": os.path.relpath(output, ROOT),
        "policy": {
            "source_asset_modified": False,
            "source_asset_overwritten": False,
            "mannequin_imported": False,
            "universal_animation_library_imported": False,
            "skeleton_modified": False,
            "vertex_weights_modified": False,
            "vertex_groups_modified": False,
            "materials_modified": False,
            "shape_key_relative_offsets_preserved": True,
            "ear_displacement_applied_to_all_shape_keys": True,
            "non_ear_body_vertices_modified": False,
            "hair_or_eyes_modified": False,
        },
        "armature": {
            "name": armature.name,
            "bone_count": len(armature.data.bones),
            "hierarchy_preserved": True,
        },
        "body": {
            "object": body.name,
            "vertex_count": original_vertex_count,
            "polygon_count": original_polygon_count,
            "vertex_groups": original_groups,
            "materials": original_materials,
        },
        "removed_horn_objects": removed_horn_names,
        "ear_edit": {
            "method": "Rounded outer-cap remap applied consistently to Basis and every morph target; outer tip vertical profile compresses progressively toward the lateral edge while root attachment and inner-ear detail remain.",
            "midpoint_lateral_factor": EAR_MIDPOINT_WIDTH_FACTOR,
            "top_bottom_lateral_factor": EAR_EDGE_WIDTH_FACTOR,
            "profile_power": EAR_PROFILE_POWER,
            "vertical_scale": EAR_VERTICAL_SCALE,
            "outer_cap_compression": EAR_OUTER_CAP_COMPRESSION,
            "edited_surface_islands": edited_components,
            "topology_guard": "Exactly two matching islands per side.",
        },
        "remaining_meshes": [
            obj.name for obj in bpy.context.scene.objects if obj.type == "MESH"
        ],
    }
    with open(report_path, "w", encoding="utf-8") as handle:
        json.dump(report, handle, indent=2)

    print("\n{} TEST CANDIDATE EXPORTED".format(label.upper()))
    print("Output: {}".format(output))
    print("Report: {}".format(report_path))
    print("Bones: {}".format(len(armature.data.bones)))
    print("Ear islands edited: {}".format(len(edited_components)))
    print("Horn objects removed: {}".format(", ".join(removed_horn_names)))
    return report


os.makedirs(REPORT_DIR, exist_ok=True)
results = []
for gender, settings in CHARACTERS.items():
    results.append(process_character(gender, settings))

print("\nELF-BASED HUMAN TEST CANDIDATES COMPLETE")
for result in results:
    print("{}: {}".format(result["gender"], result["status"]))
