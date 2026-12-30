import bpy
import json
import os
import sys
from mathutils import Vector

def arg_value(name, default):
    argv = sys.argv
    if "--" not in argv:
        return default
    args = argv[argv.index("--") + 1:]
    for i, value in enumerate(args):
        if value == name and i + 1 < len(args):
            return args[i + 1]
    return default

ROOT = os.path.abspath(arg_value("--root", os.path.dirname(os.path.dirname(os.path.dirname(__file__)))))
OUTPUT = os.path.abspath(arg_value("--output", os.path.join(ROOT, "reports", "character_asset_report.json")) )

ASSETS = [
    ("Human_Male", "public/assets/models/races/Human_Male.glb"),
    ("Human_Female", "public/assets/models/races/Human_Female.glb"),
    ("Elf_Male", "public/assets/models/races/Elf_Male.glb"),
    ("Elf_Female", "public/assets/models/races/Elf_Female.glb"),
    ("Orc_Male", "public/assets/models/races/Orc_Male.glb"),
    ("Orc_Female", "public/assets/models/races/Orc_Female.glb"),
    ("UAL1_Standard", "public/assets/models/animations/UAL1_Standard.glb"),
]

def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images, bpy.data.actions):
        for block in list(datablocks):
            if block.users == 0:
                datablocks.remove(block)

def bone_tree(armature):
    bones = armature.data.bones
    return [
        {
            "name": bone.name,
            "parent": bone.parent.name if bone.parent else None,
            "use_deform": bool(bone.use_deform),
        }
        for bone in bones
    ]

def inspect_asset(label, relative_path):
    path = os.path.join(ROOT, relative_path)
    result = {"label": label, "path": relative_path, "exists": os.path.isfile(path)}
    if not result["exists"]:
        result["error"] = "File not found"
        return result

    clear_scene()
    try:
        bpy.ops.import_scene.gltf(filepath=path)
    except Exception as exc:
        result["error"] = "Import failed: " + str(exc)
        return result

    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    armatures = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    result["mesh_count"] = len(meshes)
    result["armature_count"] = len(armatures)
    result["meshes"] = []
    material_names = set()

    for obj in meshes:
        for material in obj.data.materials:
            if material:
                material_names.add(material.name)
        result["meshes"].append({
            "name": obj.name,
            "vertices": len(obj.data.vertices),
            "polygons": len(obj.data.polygons),
            "materials": [m.name if m else None for m in obj.data.materials],
            "vertex_groups": len(obj.vertex_groups),
        })

    result["materials"] = sorted(material_names)
    result["actions"] = sorted({action.name for action in bpy.data.actions})

    if armatures:
        armature = armatures[0]
        result["armature_name"] = armature.name
        result["bone_count"] = len(armature.data.bones)
        result["bones"] = bone_tree(armature)
        result["armature_scale"] = [round(float(v), 6) for v in armature.scale]
    else:
        result["bone_count"] = 0
        result["bones"] = []

    bpy.context.view_layer.update()
    bounds = []
    for obj in meshes:
        for corner in obj.bound_box:
            bounds.append(obj.matrix_world @ Vector(corner))
    if bounds:
        mins = [min(v[i] for v in bounds) for i in range(3)]
        maxs = [max(v[i] for v in bounds) for i in range(3)]
        result["dimensions"] = [round(maxs[i] - mins[i], 5) for i in range(3)]
        result["bounds_min"] = [round(v, 5) for v in mins]
        result["bounds_max"] = [round(v, 5) for v in maxs]

    return result

report = {
    "blender_version": bpy.app.version_string,
    "assets": [inspect_asset(label, path) for label, path in ASSETS],
}

reference = next((a for a in report["assets"] if a["label"] == "UAL1_Standard" and a.get("bones")), None)
if reference:
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "backups/UAL1_Standard.glb"))
    ref_armature = next(
        (obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"), None
    )
    ref_bone_matrices = {
        bone.name: [[float(ref_armature.data.bones[bone.name].matrix_local[r][c]) for c in range(4)] for r in range(4)]
        for bone in ref_armature.data.bones
    }
    ref_signature = [(b["name"], b["parent"]) for b in reference["bones"]]
    report["animation_compatibility"] = {}
    for asset in report["assets"]:
        if asset.get("bones"):
            clear_scene()
            bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, asset["path"]))
            asset_armature = next(
                (obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"), None
            )
            signature = [(b["name"], b["parent"]) for b in asset["bones"]]
            name_to_parent = {name: parent for name, parent in signature}
            ref_name_to_parent = {name: parent for name, parent in ref_signature}
            missing = [name for name, parent in ref_signature if name not in name_to_parent]
            extra = [name for name, parent in signature if name not in ref_name_to_parent]
            parent_mismatches = [
                {"bone": name, "asset_parent": name_to_parent[name], "ual1_parent": ref_name_to_parent[name]}
                for name, parent in ref_signature
                if name in name_to_parent and name_to_parent[name] != ref_name_to_parent[name]
            ]
            asset_bones = {bone.name: bone for bone in asset_armature.data.bones}
            rest_pose_differences = []
            rest_orientation_differences = []
            for bone_name, ref_matrix_values in ref_bone_matrices.items():
                if bone_name not in asset_bones:
                    continue
                asset_matrix = asset_bones[bone_name].matrix_local
                ref_matrix = __import__("mathutils").Matrix(ref_matrix_values)
                max_delta = max(
                    abs(ref_matrix_values[row][col] - asset_matrix[row][col])
                    for row in range(4) for col in range(4)
                )
                ref_rotation = ref_matrix.to_3x3().normalized().to_quaternion()
                asset_rotation = asset_matrix.to_3x3().normalized().to_quaternion()
                angle_delta = ref_rotation.rotation_difference(asset_rotation).angle
                if max_delta > 0.0001:
                    rest_pose_differences.append({
                        "bone": bone_name,
                        "max_matrix_delta": round(max_delta, 6),
                    })
                if angle_delta > 0.001:
                    rest_orientation_differences.append({
                        "bone": bone_name,
                        "rotation_difference_degrees": round(angle_delta * 57.295779513, 4),
                    })
            report["animation_compatibility"][asset["label"]] = {
                "matches_ual1_hierarchy_exactly": signature == ref_signature,
                "bone_count_matches": len(signature) == len(ref_signature),
                "missing_ual1_bones": missing,
                "extra_asset_bones": extra,
                "parent_mismatches": parent_mismatches,
                "asset_bone_order_matches": signature == ref_signature,
                "first_asset_bones": [name for name, parent in signature[:20]],
                "first_ual1_bones": [name for name, parent in ref_signature[:20]],
                "rest_pose_difference_count": len(rest_pose_differences),
                "rest_pose_differences_sample": rest_pose_differences[:20],
                "rest_orientation_difference_count": len(rest_orientation_differences),
                "rest_orientation_differences_sample": rest_orientation_differences[:20],
            }

os.makedirs(os.path.dirname(OUTPUT), exist_ok=True)
with open(OUTPUT, "w", encoding="utf-8") as handle:
    json.dump(report, handle, indent=2)

print("\nCHARACTER ASSET INSPECTION")
for asset in report["assets"]:
    if asset.get("error"):
        print("{}: {}".format(asset["label"], asset["error"]))
    else:
        print("{}: meshes={} armatures={} bones={} dimensions={} actions={}".format(
            asset["label"],
            asset.get("mesh_count", 0),
            asset.get("armature_count", 0),
            asset.get("bone_count", 0),
            asset.get("dimensions"),
            len(asset.get("actions", [])),
        ))
        compatibility = report.get("animation_compatibility", {}).get(asset["label"])
        if compatibility:
            print("  UAL1 exact hierarchy match: {}".format(compatibility["matches_ual1_hierarchy_exactly"]))
            if not compatibility["matches_ual1_hierarchy_exactly"]:
                print("  Missing UAL1 bones: {}".format(compatibility["missing_ual1_bones"]))
                print("  Extra asset bones: {}".format(compatibility["extra_asset_bones"]))
                print("  Parent mismatches: {}".format(compatibility["parent_mismatches"]))
                print("  Bone order matches: {}".format(compatibility["asset_bone_order_matches"]))
                print("  Rest-pose matrix differences: {}".format(compatibility["rest_pose_difference_count"]))
                print("  First differing rest-pose bones: {}".format(compatibility["rest_pose_differences_sample"][:8]))
                print("  Bones with rest-orientation differences: {}".format(compatibility["rest_orientation_difference_count"]))
                print("  First differing bone orientations: {}".format(compatibility["rest_orientation_differences_sample"][:8]))
print("Full report: {}".format(OUTPUT))
