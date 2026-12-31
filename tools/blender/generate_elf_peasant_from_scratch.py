#!/usr/bin/env python3
"""Generate an original, simple fantasy peasant outfit around the Elf Male rig.

This is a geometry-first experiment. It does not import or reuse the Quaternius
outfit, does not use the Universal Animation Library mannequin, and does not
modify the target character. All generated clothing is weighted to the target
armature by anatomical bone regions.
"""
import argparse
import json
import math
import sys
import struct
from pathlib import Path

import bpy
from mathutils import Vector


def get_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--base", default="public/assets/models/races/Elf_Male.glb")
    p.add_argument("--output", default="public/assets/models/outfits/Elf_Male_Peasant_Procedural.glb")
    p.add_argument("--report", default="reports/procedural_outfit/Elf_Male_Peasant_Procedural.json")
    p.add_argument("--clearance", type=float, default=0.018)
    return p.parse_args(argv)


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


def bone(rig, *names):
    for name in names:
        item = rig.data.bones.get(name)
        if item:
            return item
    raise RuntimeError("Required rig bone not found: " + " / ".join(names))


def local_point(b):
    return b.head_local.copy()


def make_material(name, color, roughness=0.82, metallic=0.0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1.0)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def add_mesh(name, verts, faces, rig, weights, material):
    mesh = bpy.data.meshes.new(name + "Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.matrix_world = rig.matrix_world.copy()
    obj.data.materials.append(material)
    groups = {}
    for group_name in sorted({name for assignments in weights for name in assignments}):
        groups[group_name] = obj.vertex_groups.new(name=group_name)
    for index, assignments in enumerate(weights):
        for group_name, value in assignments.items():
            if value > 0.0001:
                groups[group_name].add([index], float(value), "REPLACE")
    mod = obj.modifiers.new("ElfMale_Armature", "ARMATURE")
    mod.object = rig
    mod.use_vertex_groups = True
    mod.use_bone_envelopes = False
    return obj


def ring_shell(name, z_rings, center_x, center_y, rig, group_for_z, material,
               segments=32, clearance=0.018, ellipse_depth=0.78):
    verts, faces, weights = [], [], []
    for z, rx, ry in z_rings:
        rx += clearance
        ry += clearance
        for j in range(segments):
            angle = 2.0 * math.pi * j / segments
            verts.append((center_x + math.cos(angle) * rx,
                          center_y + math.sin(angle) * ry, z))
            weights.append({group_for_z(z): 1.0})
    for r in range(len(z_rings) - 1):
        for j in range(segments):
            a = r * segments + j
            b = r * segments + (j + 1) % segments
            faces.append((a, b, b + segments, a + segments))
    # Close the top and bottom with small inset caps to avoid open edges.
    for ring_index in (0, len(z_rings) - 1):
        start = ring_index * segments
        cx = sum(verts[start + j][0] for j in range(segments)) / segments
        cy = sum(verts[start + j][1] for j in range(segments)) / segments
        cz = z_rings[ring_index][0]
        center_index = len(verts)
        verts.append((cx, cy, cz))
        weights.append({group_for_z(cz): 1.0})
        for j in range(segments):
            a = start + j
            b = start + (j + 1) % segments
            faces.append((center_index, b, a) if ring_index == 0 else
                         (center_index, a, b))
    return add_mesh(name, verts, faces, rig, weights, material)


def tube_between(name, start, end, radius_start, radius_end, rig,
                 start_bone, end_bone, material, clearance=0.012,
                 segments=16, rings=8, depth_scale=0.82):
    axis = (end - start).normalized()
    helper = Vector((0, 1, 0))
    if abs(axis.dot(helper)) > 0.92:
        helper = Vector((1, 0, 0))
    side = axis.cross(helper).normalized()
    other = axis.cross(side).normalized()
    verts, faces, weights = [], [], []
    for ri in range(rings + 1):
        t = ri / rings
        center = start.lerp(end, t)
        radius = radius_start * (1.0 - t) + radius_end * t + clearance
        bone_name = start_bone if t < 0.48 else end_bone
        for j in range(segments):
            a = 2.0 * math.pi * j / segments
            p = center + side * (math.cos(a) * radius) + other * (math.sin(a) * radius * depth_scale)
            verts.append(tuple(p))
            blend = min(1.0, max(0.0, (t - 0.30) / 0.40))
            if start_bone == end_bone:
                weights.append({start_bone: 1.0})
            else:
                weights.append({start_bone: 1.0 - blend, end_bone: blend})
    for r in range(rings):
        for j in range(segments):
            a = r * segments + j
            b = r * segments + (j + 1) % segments
            faces.append((a, b, b + segments, a + segments))
    return add_mesh(name, verts, faces, rig, weights, material)


def audit_generated_skinning(objects, rig):
    """Capture exact vertex-group influences before GLB export."""
    bone_names = {b.name for b in rig.data.bones}
    mesh_reports = []
    for obj in objects:
        if obj.type != "MESH":
            continue
        group_names = {group.name for group in obj.vertex_groups}
        group_lookup = {group.index: group.name for group in obj.vertex_groups}
        weighted_counts = {name: 0 for name in group_names}
        unweighted_vertices = []
        for vertex in obj.data.vertices:
            total = 0.0
            for assignment in vertex.groups:
                if assignment.weight > 1e-8:
                    name = group_lookup.get(assignment.group, "<unknown>")
                    weighted_counts[name] = weighted_counts.get(name, 0) + 1
                    total += assignment.weight
            if total <= 1e-8:
                unweighted_vertices.append(vertex.index)
        mesh_reports.append({
            "mesh": obj.name,
            "vertex_count": len(obj.data.vertices),
            "vertex_groups": sorted(group_names),
            "weighted_vertex_counts": weighted_counts,
            "groups_without_matching_rig_bone": sorted(group_names - bone_names),
            "unweighted_vertex_count": len(unweighted_vertices),
            "unweighted_vertex_samples": unweighted_vertices[:20],
            "neutral_bone_group_present": "neutral_bone" in group_names,
            "neutral_bone_weighted_vertex_count": weighted_counts.get("neutral_bone", 0),
        })
    return mesh_reports



def inspect_exported_glb_skinning(glb_path):
    """Read actual GLB skin joints and weighted JOINTS_0 references."""
    raw = Path(glb_path).read_bytes()
    if len(raw) < 20 or raw[:4] != b"glTF":
        raise RuntimeError("Exported file is not a valid GLB container.")
    version, total_length = struct.unpack_from("<II", raw, 4)
    if version != 2 or total_length != len(raw):
        raise RuntimeError("Unexpected GLB header/version/length.")
    offset = 12
    document = None
    binary = b""
    while offset < len(raw):
        chunk_length, chunk_type = struct.unpack_from("<II", raw, offset)
        offset += 8
        chunk = raw[offset:offset + chunk_length]
        offset += chunk_length
        if chunk_type == 0x4E4F534A:
            document = json.loads(chunk.decode("utf-8").rstrip(" \\t\\r\\n\\0"))
        elif chunk_type == 0x004E4942:
            binary = chunk
    if document is None:
        raise RuntimeError("GLB JSON chunk was not found.")

    component_formats = {5121: ("B", 1), 5123: ("H", 2), 5125: ("I", 4), 5126: ("f", 4)}

    def read_accessor(index):
        accessor = document["accessors"][index]
        view = document["bufferViews"][accessor["bufferView"]]
        fmt, component_size = component_formats[accessor["componentType"]]
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4,
                 "MAT2": 4, "MAT3": 9, "MAT4": 16}[accessor["type"]]
        stride = view.get("byteStride", component_size * width)
        start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        values = []
        for item in range(accessor["count"]):
            values.append(struct.unpack_from("<" + fmt * width, binary, start + item * stride))
        return values

    nodes = document.get("nodes", [])
    names = {i: node.get("name", "node_" + str(i)) for i, node in enumerate(nodes)}
    skins = document.get("skins", [])
    mesh_reports, totals, neutral_refs = [], {}, []
    for node_index, node in enumerate(nodes):
        if "mesh" not in node or "skin" not in node:
            continue
        skin = skins[node["skin"]]
        joints = [names.get(j, "node_" + str(j)) for j in skin.get("joints", [])]
        mesh_def = document["meshes"][node["mesh"]]
        for primitive_index, primitive in enumerate(mesh_def.get("primitives", [])):
            attrs = primitive.get("attributes", {})
            if "JOINTS_0" not in attrs or "WEIGHTS_0" not in attrs:
                continue
            joint_rows = read_accessor(attrs["JOINTS_0"])
            weight_rows = read_accessor(attrs["WEIGHTS_0"])
            weighted, neutral_vertices = {}, []
            for vertex_index, (joint_row, weight_row) in enumerate(zip(joint_rows, weight_rows)):
                for joint_slot, weight in zip(joint_row, weight_row):
                    if weight <= 1e-8:
                        continue
                    joint_name = joints[joint_slot] if joint_slot < len(joints) else "<joint-index-out-of-range>"
                    weighted[joint_name] = weighted.get(joint_name, 0) + 1
                    if joint_name == "neutral_bone":
                        neutral_vertices.append(vertex_index)
            for name, count in weighted.items():
                totals[name] = totals.get(name, 0) + count
            item = {
                "node": node.get("name", mesh_def.get("name", "mesh_" + str(node["mesh"]))),
                "node_index": node_index, "mesh_index": node["mesh"],
                "primitive_index": primitive_index, "skin_index": node["skin"],
                "skin_joint_count": len(joints), "weighted_joint_slot_counts": weighted,
                "neutral_bone_weighted_vertex_count": len(set(neutral_vertices)),
                "neutral_bone_vertex_samples": sorted(set(neutral_vertices))[:20],
            }
            mesh_reports.append(item)
            if neutral_vertices:
                neutral_refs.append(item)
    return {
        "glb_version": version, "node_count": len(nodes), "skin_count": len(skins),
        "skinned_primitive_count": len(mesh_reports),
        "weighted_joint_influence_counts": totals,
        "neutral_bone_references": neutral_refs, "skinned_primitives": mesh_reports,
    }


def main():
    args = get_args()
    base_path = Path(args.base).resolve()
    output_path = Path(args.output).resolve()
    report_path = Path(args.report).resolve()
    if not base_path.is_file():
        raise FileNotFoundError(str(base_path))
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(base_path))
    imported_object_ids = {o.as_pointer() for o in bpy.context.scene.objects}
    rigs = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
    if len(rigs) != 1:
        raise RuntimeError("Expected exactly one armature in target GLB; found " + str(len(rigs)))
    rig = rigs[0]
    required = {
        "pelvis": bone(rig, "pelvis"),
        "spine1": bone(rig, "spine_01"),
        "spine2": bone(rig, "spine_02"),
        "spine3": bone(rig, "spine_03"),
        "clav_l": bone(rig, "clavicle_l"),
        "clav_r": bone(rig, "clavicle_r"),
        "upper_l": bone(rig, "upperarm_l"),
        "upper_r": bone(rig, "upperarm_r"),
        "lower_l": bone(rig, "lowerarm_l"),
        "lower_r": bone(rig, "lowerarm_r"),
        "thigh_l": bone(rig, "thigh_l"),
        "thigh_r": bone(rig, "thigh_r"),
        "calf_l": bone(rig, "calf_l"),
        "calf_r": bone(rig, "calf_r"),
        "foot_l": bone(rig, "foot_l"),
        "foot_r": bone(rig, "foot_r"),
    }
    # Generate in armature-local coordinates. This keeps geometry independent
    # of the imported scene object's world transform.
    inv_rig = rig.matrix_world.inverted()
    def p(b):
        return inv_rig @ (rig.matrix_world @ b.head_local)
    pelvis_z = required["pelvis"].head_local.z
    spine1_z = required["spine1"].head_local.z
    spine2_z = required["spine2"].head_local.z
    spine3_z = required["spine3"].head_local.z
    neck_z = required["spine3"].tail_local.z
    pelvis = required["pelvis"].head_local
    spine1 = required["spine1"].head_local
    spine2 = required["spine2"].head_local
    spine3 = required["spine3"].head_local
    body_meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and "body" in o.name.lower()]
    if not body_meshes:
        raise RuntimeError("Target GLB has no mesh with 'body' in its name.")
    body_points = []
    for obj in body_meshes:
        for v in obj.data.vertices:
            body_points.append(inv_rig @ (obj.matrix_world @ v.co))
    min_x = min(v.x for v in body_points); max_x = max(v.x for v in body_points)
    min_y = min(v.y for v in body_points); max_y = max(v.y for v in body_points)
    center_x = (min_x + max_x) * 0.5
    center_y = (min_y + max_y) * 0.5
    # Slice the actual body mesh at torso heights to estimate its silhouette.
    def radii_at(z):
        band = [v for v in body_points if abs(v.z - z) < 0.035]
        if len(band) < 8:
            band = sorted(body_points, key=lambda v: abs(v.z-z))[:40]
        return (max(abs(v.x-center_x) for v in band),
                max(abs(v.y-center_y) for v in band))
    cloth = make_material("Peasant | undyed linen", (0.48, 0.39, 0.25))
    dark_cloth = make_material("Peasant | dark wool", (0.16, 0.105, 0.065))
    leather = make_material("Peasant | worn brown leather", (0.105, 0.047, 0.022))
    iron = make_material("Peasant | aged iron", (0.20, 0.22, 0.22), 0.48, 0.72)

    # Tunic: body-derived elliptical cross-sections, slightly loose, with a
    # longer hem and a subtle shoulder taper.
    torso_z = [pelvis_z + 0.035, spine1_z, spine2_z, spine3_z, neck_z - 0.025]
    torso_rings = []
    for z in torso_z:
        rx, ry = radii_at(z)
        torso_rings.append((z, rx * (1.13 if z < spine2_z else 1.10),
                            ry * (1.12 if z < spine2_z else 1.10)))
    def torso_group(z):
        if z < spine1_z + 0.025: return "pelvis"
        if z < spine2_z: return "spine_01"
        if z < spine3_z: return "spine_02"
        return "spine_03"
    ring_shell("Peasant_Tunic", torso_rings, center_x, center_y, rig,
               torso_group, cloth, segments=40, clearance=args.clearance)

    # Trousers: two independent tapered shells, each weighted to thigh/calf.
    for side, thigh_key, calf_key in (("L","thigh_l","calf_l"),("R","thigh_r","calf_r")):
        thigh = required[thigh_key].head_local
        calf = required[calf_key].head_local
        foot = required["foot_"+side.lower()].head_local
        hip_x = thigh.x
        hip_y = thigh.y
        top_z = max(pelvis_z + 0.07, thigh.z + 0.10)
        knee_z = (thigh.z + calf.z) * 0.5
        ankle_z = calf.z + (foot.z - calf.z) * 0.78
        upper_r = max(0.075, radii_at((top_z+knee_z)*0.5)[0] * 0.46)
        lower_r = max(0.055, upper_r * 0.72)
        rings = [(top_z, upper_r*1.05, upper_r*0.78),
                 (knee_z, upper_r*0.82, upper_r*0.72),
                 (ankle_z, lower_r, lower_r*0.80)]
        verts, faces, weights = [], [], []
        seg = 24
        for z, rx, ry in rings:
            for j in range(seg):
                a = 2*math.pi*j/seg
                verts.append((hip_x + math.cos(a)*rx, hip_y + math.sin(a)*ry, z))
                weights.append({"thigh_"+side.lower(): 1.0} if z > knee_z else
                               {"calf_"+side.lower(): 1.0})
        for r in range(2):
            for j in range(seg):
                a=r*seg+j; b=r*seg+(j+1)%seg
                faces.append((a,b,b+seg,a+seg))
        add_mesh("Peasant_Trousers_"+side, verts, faces, rig, weights, dark_cloth)

        # Boots overlap the trouser cuff slightly and have a broader toe volume.
        boot_top = ankle_z + 0.045
        boot_bottom = foot.z - 0.035
        boot_center = Vector((foot.x, foot.y, (boot_top+boot_bottom)*0.5))
        tube_between("Peasant_Boot_"+side, Vector((hip_x, hip_y, boot_top)),
                     Vector((foot.x, foot.y-0.025, boot_bottom)),
                     0.085, 0.105, rig, "calf_"+side.lower(),
                     "foot_"+side.lower(), leather, clearance=0.006, depth_scale=0.90)
        # Toe cap: a broad, low ellipsoid positioned forward along local -Y.
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12,
            location=(foot.x, foot.y-0.095, foot.z-0.035))
        toe = bpy.context.object
        toe.name = "Peasant_Boot_Toe_"+side
        toe.scale = (0.105, 0.145, 0.065)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        toe.matrix_world = rig.matrix_world @ toe.matrix_world
        toe.data.materials.append(leather)
        group = toe.vertex_groups.new(name="foot_"+side.lower())
        group.add(list(range(len(toe.data.vertices))), 1.0, "REPLACE")
        mod = toe.modifiers.new("ElfMale_Armature", "ARMATURE"); mod.object = rig

    # Sleeves follow the actual upper/lower arm bone endpoints.
    for side in ("l","r"):
        clav = required["clav_"+side]
        upper = required["upper_"+side]
        lower = required["lower_"+side]
        shoulder = clav.tail_local.copy()
        elbow = upper.tail_local.copy()
        wrist = lower.tail_local.copy()
        tube_between("Peasant_Sleeve_Upper_"+side.upper(), shoulder, elbow,
                     0.105, 0.082, rig, "upperarm_"+side, "upperarm_"+side,
                     cloth, clearance=0.012, depth_scale=0.88)
        tube_between("Peasant_Sleeve_Lower_"+side.upper(), elbow, wrist,
                     0.082, 0.065, rig, "upperarm_"+side, "lowerarm_"+side,
                     cloth, clearance=0.012, depth_scale=0.88)

    # Belt: separate leather band and simple iron buckle at waist front.
    waist_z = spine1_z + (spine2_z-spine1_z)*0.18
    rx, ry = radii_at(waist_z)
    belt_rings = [(waist_z-0.018, rx*1.14, ry*1.14),
                  (waist_z+0.018, rx*1.14, ry*1.14)]
    ring_shell("Peasant_Leather_Belt", belt_rings, center_x, center_y,
               rig, lambda z: "spine_01", leather, segments=40, clearance=0.004)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(center_x, center_y-ry*1.17, waist_z))
    buckle = bpy.context.object
    buckle.name = "Peasant_Belt_Buckle"
    buckle.scale = (0.095, 0.025, 0.075)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    buckle.matrix_world = rig.matrix_world @ buckle.matrix_world
    buckle.data.materials.append(iron)
    vg = buckle.vertex_groups.new(name="spine_01")
    vg.add(list(range(len(buckle.data.vertices))), 1.0, "REPLACE")
    mod = buckle.modifiers.new("ElfMale_Armature", "ARMATURE"); mod.object = rig

    # Export only objects created by this generator. Imported race meshes are
    # references for dimensions and must never be included in the outfit GLB.
    clothing = [
        o for o in bpy.context.scene.objects
        if o.type == "MESH" and o.as_pointer() not in imported_object_ids
    ]
    if not clothing:
        raise RuntimeError("The procedural generator did not create any clothing meshes.")

    # Make the armature the actual parent of every generated skinned mesh,
    # preserving each mesh's world transform for a clean glTF skin export.
    for obj in clothing:
        world_matrix = obj.matrix_world.copy()
        obj.parent = rig
        obj.matrix_world = world_matrix

    bpy.ops.object.select_all(action="DESELECT")
    for obj in clothing + [rig]:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    output_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(output_path), export_format="GLB",
        use_selection=True, export_skins=True, export_animations=False,
        export_apply=False)
    skinning_audit = audit_generated_skinning(clothing, rig)
    exported_skinning_audit = inspect_exported_glb_skinning(output_path)
    report = {
        "status": "procedural_outfit_exported",
        "output": str(output_path),
        "target_rig": rig.name,
        "bone_count": len(rig.data.bones),
        "rig_bones": [
            {
                "name": b.name,
                "parent": b.parent.name if b.parent else None,
                "use_deform": bool(b.use_deform),
            }
            for b in rig.data.bones
        ],
        "skinning_audit": skinning_audit,
        "exported_glb_skinning_audit": exported_skinning_audit,
        "neutral_bone_group_meshes": [
            item["mesh"] for item in skinning_audit if item["neutral_bone_group_present"]
        ],
        "unweighted_vertex_meshes": [
            item["mesh"] for item in skinning_audit if item["unweighted_vertex_count"]
        ],
        "generated_meshes": [o.name for o in clothing],
        "design": ["undyed linen tunic", "dark wool trousers", "brown leather boots",
                   "leather belt", "aged iron buckle"],
        "source_outfit_imported": False,
        "universal_animation_library_mannequin_used": False,
        "target_character_modified": False,
        "note": "Procedural prototype. Exported GLB skin data is audited separately from Blender vertex groups; inspect fit and deformation in Blender/game before production use."
    }
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("PROCEDURAL OUTFIT:", output_path)
    print("REPORT:", report_path)
    print("GENERATED MESHES:", len(clothing))


if __name__ == "__main__":
    main()
