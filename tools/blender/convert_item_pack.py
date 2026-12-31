#!/usr/bin/env python3
"""
Convert the Quaternius Ultimate RPG Items Pack FBX collection to GLB masters.

Run from the repository root:
  /usr/local/bin/blender --background --python tools/blender/convert_item_pack.py

Source FBX files are read only. Converted GLBs are written to:
  public/assets/models/items/masters/

After a GLB is exported and validated, its record is added to data/items.json.
Existing item records are preserved and duplicate IDs are updated in place.
"""

import json
import re
import sys
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
SOURCE_DIR = ROOT / "public/assets/models/items/Ultimate RPG Items Pack - Aug 2019/FBX"
OUTPUT_DIR = ROOT / "public/assets/models/items/masters"
CATALOG_FILE = ROOT / "data/items.json"
MASTER_WEB_PREFIX = "public/assets/models/items/masters"


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (
        bpy.data.meshes,
        bpy.data.curves,
        bpy.data.armatures,
        bpy.data.materials,
        bpy.data.images,
        bpy.data.actions,
        bpy.data.cameras,
        bpy.data.lights,
    ):
        for datablock in list(datablocks):
            if datablock.users == 0:
                datablocks.remove(datablock)


def display_name(stem):
    name = re.sub(r"([a-z])([A-Z])", r"\1 \2", stem)
    name = name.replace("_", " ").replace("-", " ")
    name = re.sub(r"\s+", " ", name).strip()
    return name


def classify(stem):
    value = stem.lower()

    if value.startswith("armor"):
        return "armor", "Armor"
    if any(token in value for token in (
        "axe", "bow", "dagger", "dart", "hammer", "sword", "arrow"
    )):
        return "weapon", "Weapons"
    if any(token in value for token in (
        "necklace", "ring", "glove", "crown", "chalice"
    )):
        return "accessory", "Accessories"
    if value.startswith("potion"):
        return "gear", "Potions"
    if value.startswith("book") or value in ("parchment", "scroll"):
        return "gear", "Books and Scrolls"
    if value.startswith("key") or value == "padlock":
        return "gear", "Keys and Locks"
    if value.startswith("chest"):
        return "gear", "Containers"
    if value in ("backpack", "bag", "pouch"):
        return "gear", "Bags"
    if value in ("coin", "coin_skull", "coin_star", "gold_ingots", "mineral"):
        return "gear", "Currency and Materials"
    if value.startswith("crystal"):
        return "gear", "Crystals"
    if value.startswith("heart") or value.startswith("skull") or value in (
        "bone", "fishbone", "chickenleg"
    ):
        return "gear", "Components"
    if value.startswith("snowflake") or value == "star":
        return "gear", "Miscellaneous"
    return "gear", "Miscellaneous"


def item_tags(stem, category, subcategory):
    """Assign conservative searchable tags from the source filename and category."""
    value = stem.lower()
    tags = {category, subcategory.lower().replace(" and ", "-").replace(" ", "-")}

    token_groups = {
        "armor": ("armor", "helmet", "helm", "shield", "mail", "plate"),
        "weapon": ("axe", "bow", "dagger", "dart", "hammer", "sword", "arrow"),
        "magic": ("crystal", "potion", "magic", "rune", "staff"),
        "container": ("chest", "bag", "backpack", "pouch", "box"),
        "document": ("book", "scroll", "parchment", "paper"),
        "currency": ("coin", "gold", "ingot"),
        "material": ("bone", "fishbone", "mineral", "skull"),
        "jewelry": ("necklace", "ring", "crown", "chalice"),
        "consumable": ("potion", "food", "chickenleg", "fish"),
        "tool": ("key", "padlock"),
    }
    for tag, tokens in token_groups.items():
        if any(token in value for token in tokens):
            tags.add(tag)

    # Preserve stable, readable tags without inferring gameplay statistics.
    return sorted(tag for tag in tags if tag)


def import_fbx(source_path):
    clear_scene()
    bpy.ops.import_scene.fbx(
        filepath=str(source_path),
        use_image_search=True,
        automatic_bone_orientation=False,
        force_connect_children=False,
    )

    imported = list(bpy.context.scene.objects)
    meshes = [obj for obj in imported if obj.type == "MESH"]
    if not meshes:
        raise RuntimeError("FBX import produced no mesh objects.")

    # Pack any file-based images into the exported GLB.
    for image in bpy.data.images:
        if image.source == "FILE":
            try:
                image.pack()
            except Exception as exc:
                print("WARNING: image could not be packed:", image.name, exc)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in imported:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]

    return imported, meshes


def export_one(source_path):
    output_path = OUTPUT_DIR / (source_path.stem + ".glb")
    imported, meshes = import_fbx(source_path)

    bpy.ops.export_scene.gltf(
        filepath=str(output_path),
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_animations=True,
        export_skins=True,
        export_morph=True,
        export_yup=True,
    )

    if not output_path.is_file() or output_path.stat().st_size < 20:
        raise RuntimeError("GLB export is missing or unexpectedly small.")

    with output_path.open("rb") as handle:
        if handle.read(4) != b"glTF":
            raise RuntimeError("Export does not have a valid GLB header.")

    # Round-trip the exported GLB through Blender before it is catalogued.
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(output_path))
    roundtrip_meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not roundtrip_meshes:
        raise RuntimeError("Exported GLB could not be re-imported with mesh geometry.")

    category, subcategory = classify(source_path.stem)
    item_id = "item-" + re.sub(r"[^a-z0-9]+", "-", source_path.stem.lower()).strip("-")
    model_path = MASTER_WEB_PREFIX + "/" + output_path.name

    record = {
        "id": item_id,
        "name": display_name(source_path.stem),
        "category": category,
        "subcategory": subcategory,
        "description": "Quaternius Ultimate RPG Items Pack master model.",
        "tags": item_tags(source_path.stem, category, subcategory),
        "masterSource": model_path,
        "runtimeModel": "",
        "active": True,
    }

    print(
        "CONVERTED: {} -> {} | meshes={} objects={} bytes={}".format(
            source_path.name,
            output_path.name,
            len(roundtrip_meshes),
            len(imported),
            output_path.stat().st_size,
        )
    )
    return record


def update_catalog(records):
    if CATALOG_FILE.exists():
        with CATALOG_FILE.open("r", encoding="utf-8") as handle:
            data = json.load(handle)
    else:
        data = {"schemaVersion": 1, "items": []}

    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise RuntimeError("data/items.json has an unexpected structure.")

    existing = {item.get("id"): index for index, item in enumerate(data["items"]) if isinstance(item, dict)}
    for record in records:
        if record["id"] in existing:
            index = existing[record["id"]]
            # Preserve administrator edits while ensuring the master path is current.
            current = data["items"][index]
            current.update({
                "name": record["name"],
                "category": record["category"],
                "subcategory": record["subcategory"],
                "description": record["description"],
                "tags": record["tags"],
                "masterSource": record["masterSource"],
            })
            current.setdefault("runtimeModel", "")
            current.setdefault("active", True)
        else:
            data["items"].append(record)

    data["schemaVersion"] = max(1, int(data.get("schemaVersion", 1)))
    CATALOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    temporary = CATALOG_FILE.with_suffix(".json.tmp")
    with temporary.open("w", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2, ensure_ascii=False)
        handle.write("\n")
    temporary.replace(CATALOG_FILE)


def main():
    if not SOURCE_DIR.is_dir():
        raise SystemExit("FBX source directory not found: {}".format(SOURCE_DIR))

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    sources = sorted(
        (path for path in SOURCE_DIR.iterdir() if path.is_file() and path.suffix.lower() == ".fbx"),
        key=lambda path: path.name.lower(),
    )
    if not sources:
        raise SystemExit("No FBX files found in {}".format(SOURCE_DIR))

    converted = []
    failures = []
    for source_path in sources:
        try:
            converted.append(export_one(source_path))
        except Exception as exc:
            failures.append((source_path.name, str(exc)))
            print("FAILED: {}: {}".format(source_path.name, exc))

    if converted:
        update_catalog(converted)

    print("")
    print("ITEM PACK CONVERSION SUMMARY")
    print("FBX sources found: {}".format(len(sources)))
    print("GLB masters created and catalogued: {}".format(len(converted)))
    print("Failures: {}".format(len(failures)))
    print("Master directory: {}".format(OUTPUT_DIR))
    print("Catalog: {}".format(CATALOG_FILE))
    if failures:
        for name, reason in failures:
            print(" - {}: {}".format(name, reason))
        raise SystemExit(1)


if __name__ == "__main__":
    main()
