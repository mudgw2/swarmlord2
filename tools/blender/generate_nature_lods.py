#!/usr/bin/env python3
"""Generate genuinely lighter, material-preserving tree LODs.

Run from the repository root:
  /usr/local/bin/blender --background --python tools/blender/generate_nature_lods.py

Source GLTFs are imported into a clean scene for each output. Source files are
never modified. LOD geometry is aggressively decimated and imported textures
are downscaled in memory before export.
"""
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "public" / "assets" / "models" / "nature"
OUTPUT = SOURCE / "lod"
TREES = ("CommonTree_1", "DeadTree_1", "TwistedTree_1")

# Ratios are deliberately much lower than the first pass. The texture limits
# are per longest image dimension and preserve alpha for foliage cards.
LOD_SETTINGS = {
    1: {"ratio": 0.16, "max_texture": 512},
    2: {"ratio": 0.045, "max_texture": 256},
}


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    # Remove orphaned imported datablocks so each run starts clean.
    for datablocks in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for datablock in list(datablocks):
            if datablock.users == 0:
                datablocks.remove(datablock)


def import_model(path):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(path))
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not meshes:
        raise RuntimeError("No mesh objects found in " + path.name)
    return meshes


def triangle_count(mesh_objects):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    total = 0
    for obj in mesh_objects:
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        try:
            total += sum(max(0, len(poly.vertices) - 2) for poly in mesh.polygons)
        finally:
            evaluated.to_mesh_clear()
    return total


def downscale_textures(max_dimension):
    changed = []
    seen = set()
    for image in list(bpy.data.images):
        if image.type in {"RENDER_RESULT", "COMPOSITING"} or image.size[0] <= 0 or image.size[1] <= 0:
            continue
        if image.as_pointer() in seen:
            continue
        seen.add(image.as_pointer())
        width, height = int(image.size[0]), int(image.size[1])
        longest = max(width, height)
        if longest <= max_dimension:
            continue
        scale = max_dimension / float(longest)
        new_width = max(1, int(round(width * scale)))
        new_height = max(1, int(round(height * scale)))
        image.scale(new_width, new_height)
        changed.append((image.name, width, height, new_width, new_height))
    for name, old_w, old_h, new_w, new_h in changed:
        print(f"Texture {name}: {old_w}x{old_h} -> {new_w}x{new_h}")
    return len(changed)


def export_lod(source, destination, ratio, max_texture):
    meshes = import_model(source)
    before_triangles = triangle_count(meshes)

    for obj in meshes:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        modifier = obj.modifiers.new(name="NatureLOD_Decimate", type="DECIMATE")
        modifier.decimate_type = "COLLAPSE"
        modifier.ratio = ratio
        modifier.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=modifier.name)

    downscaled_count = downscale_textures(max_texture)
    after_triangles = triangle_count(meshes)
    destination.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.export_scene.gltf(
        filepath=str(destination),
        export_format="GLB",
        export_apply=True,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_image_format="AUTO",
    )

    size_mb = destination.stat().st_size / (1024 * 1024)
    reduction = 100.0 * (1.0 - after_triangles / max(1, before_triangles))
    print(
        f"LOD {destination.name}: "
        f"{before_triangles:,} -> {after_triangles:,} triangles "
        f"({reduction:.1f}% reduction), "
        f"{downscaled_count} textures resized, {size_mb:.2f} MB"
    )


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for name in TREES:
        source = SOURCE / (name + ".gltf")
        if not source.exists():
            raise FileNotFoundError(source)
        for lod, settings in LOD_SETTINGS.items():
            destination = OUTPUT / (name + "_lod" + str(lod) + ".glb")
            export_lod(
                source,
                destination,
                settings["ratio"],
                settings["max_texture"],
            )
    print("Nature LOD generation complete. Original source assets were not modified.")


if __name__ == "__main__":
    main()
