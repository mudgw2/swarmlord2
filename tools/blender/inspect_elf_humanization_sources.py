import bpy
import json
import os
import sys
from collections import deque
from mathutils import Vector

"""
Inspect the existing SwarmLord Elf Male/Female GLBs before creating
Human-derived variants.

This is a read-only asset audit:
- Imports only Elf_Male.glb and Elf_Female.glb.
- Does not import the Universal Animation Library or any mannequin.
- Does not modify, save, or export character geometry.
- Reports mesh objects, materials, armature bindings, bone hierarchy,
  object bounds, and disconnected mesh islands.
"""

def argument(name, default):
    if "--" not in sys.argv:
        return default
    values = sys.argv[sys.argv.index("--") + 1:]
    for index, value in enumerate(values):
        if value == name and index + 1 < len(values):
            return values[index + 1]
    return default


ROOT = os.path.abspath(argument("--root", os.path.dirname(os.path.dirname(os.path.dirname(__file__)))))
OUTPUT = os.path.abspath(argument(
    "--output",
    os.path.join(ROOT, "reports", "character_humanization", "elf_source_audit.json")
))

SOURCES = {
    "male": os.path.join(ROOT, "public", "assets", "models", "races", "Elf_Male.glb"),
    "female": os.path.join(ROOT, "public", "assets", "models", "races", "Elf_Female.glb"),
}


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images, bpy.data.actions):
        for block in list(datablocks):
            if block.users == 0:
                datablocks.remove(block)


def vector_values(vector):
    return [round(float(value), 6) for value in vector]


def mesh_islands(mesh):
    adjacency = [[] for _ in mesh.vertices]
    for edge in mesh.edges:
        a, b = edge.vertices
        adjacency[a].append(b)
        adjacency[b].append(a)

    visited = set()
    islands = []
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

        coordinates = [mesh.vertices[index].co for index in indices]
        minimum = [min(point[axis] for point in coordinates) for axis in range(3)]
        maximum = [max(point[axis] for point in coordinates) for axis in range(3)]
        islands.append({
            "vertex_count": len(indices),
            "bounds_min_local": vector_values(minimum),
            "bounds_max_local": vector_values(maximum),
            "dimensions_local": vector_values([maximum[i] - minimum[i] for i in range(3)]),
        })

    islands.sort(key=lambda item: item["vertex_count"], reverse=True)
    return islands


def inspect_armature(armature):
    return {
        "name": armature.name,
        "bone_count": len(armature.data.bones),
        "bones": [
            {
                "name": bone.name,
                "parent": bone.parent.name if bone.parent else None,
                "use_deform": bool(bone.use_deform),
                "head_local": vector_values(bone.head_local),
                "tail_local": vector_values(bone.tail_local),
            }
            for bone in armature.data.bones
        ],
    }


def inspect_character(label, path):
    result = {
        "gender": label,
        "source": os.path.relpath(path, ROOT),
        "exists": os.path.isfile(path),
    }
    if not result["exists"]:
        result["error"] = "Source GLB not found."
        return result

    clear_scene()
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()

    armatures = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]

    result["armatures"] = [inspect_armature(obj) for obj in armatures]
    result["mesh_count"] = len(meshes)
    result["meshes"] = []

    for obj in meshes:
        world_corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
        world_min = [min(point[axis] for point in world_corners) for axis in range(3)]
        world_max = [max(point[axis] for point in world_corners) for axis in range(3)]
        armature_modifiers = [
            modifier for modifier in obj.modifiers
            if modifier.type == "ARMATURE"
        ]

        result["meshes"].append({
            "name": obj.name,
            "vertex_count": len(obj.data.vertices),
            "polygon_count": len(obj.data.polygons),
            "dimensions_world": vector_values([world_max[i] - world_min[i] for i in range(3)]),
            "bounds_min_world": vector_values(world_min),
            "bounds_max_world": vector_values(world_max),
            "materials": [
                material.name if material else None
                for material in obj.data.materials
            ],
            "vertex_groups": [group.name for group in obj.vertex_groups],
            "armature_modifiers": [
                {
                    "name": modifier.name,
                    "target": modifier.object.name if modifier.object else None,
                    "vertex_group": modifier.vertex_group or None,
                }
                for modifier in armature_modifiers
            ],
            "connected_components": mesh_islands(obj.data),
        })

    return result


report = {
    "blender_version": bpy.app.version_string,
    "purpose": "Read-only inspection of Elf source models for a compatible Human variant.",
    "policy": {
        "source_assets_modified": False,
        "geometry_modified": False,
        "exports_created": False,
        "universal_animation_library_imported": False,
        "mannequin_imported": False,
    },
    "characters": [
        inspect_character(label, path)
        for label, path in SOURCES.items()
    ],
}

os.makedirs(os.path.dirname(OUTPUT), exist_ok=True)
with open(OUTPUT, "w", encoding="utf-8") as handle:
    json.dump(report, handle, indent=2)

print("\nELF SOURCE HUMANIZATION AUDIT")
for character in report["characters"]:
    print("{}: exists={} meshes={} armatures={}".format(
        character["gender"],
        character.get("exists"),
        character.get("mesh_count", 0),
        len(character.get("armatures", [])),
    ))
    for mesh in character.get("meshes", []):
        print("  {} | vertices={} | materials={} | islands={}".format(
            mesh["name"],
            mesh["vertex_count"],
            mesh["materials"],
            len(mesh["connected_components"]),
        ))
        for index, island in enumerate(mesh["connected_components"][:12], start=1):
            print("    island {}: vertices={} bounds={}".format(
                index,
                island["vertex_count"],
                island["bounds_min_local"] + island["bounds_max_local"],
            ))

print("Report: {}".format(OUTPUT))
