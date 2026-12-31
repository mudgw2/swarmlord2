#!/usr/bin/env python3
"""Pack a self-contained, external-resource glTF 2.0 file into GLB.

The source mesh/binary payload is copied without geometry, skin-weight,
transform, or material conversion. External images are embedded as image
bufferViews so the resulting GLB is self-contained.
"""

from __future__ import annotations

import base64
import json
import mimetypes
import struct
import sys
from pathlib import Path
from urllib.parse import unquote, urlparse

GLB_MAGIC = 0x46546C67
GLB_VERSION = 2
JSON_CHUNK = 0x4E4F534A
BIN_CHUNK = 0x004E4942


def align4(data: bytearray, fill: int = 0) -> None:
    while len(data) % 4:
        data.append(fill)


def read_uri(uri: str, source_dir: Path) -> bytes:
    if uri.startswith("data:"):
        header, encoded = uri.split(",", 1)
        if ";base64" in header:
            return base64.b64decode(encoded)
        from urllib.parse import unquote_to_bytes
        return unquote_to_bytes(encoded)

    parsed = urlparse(uri)
    if parsed.scheme or parsed.netloc:
        raise ValueError(f"Remote resource URI is not supported: {uri}")
    return (source_dir / unquote(parsed.path)).read_bytes()


def pack(source_path: Path, output_path: Path) -> None:
    document = json.loads(source_path.read_text(encoding="utf-8"))
    if document.get("asset", {}).get("version") != "2.0":
        raise ValueError("Input must be a glTF 2.0 document.")

    meshes = document.get("meshes", [])
    mesh_names = {mesh.get("name") for mesh in meshes}
    expected_meshes = {
        "Male_Peasant_Arms",
        "Male_Peasant_Body",
        "Male_Peasant_Feet",
        "Male_Peasant_Legs",
    }
    missing = expected_meshes - mesh_names
    if missing:
        raise ValueError("Missing expected master outfit meshes: " + ", ".join(sorted(missing)))

    skins = document.get("skins", [])
    if len(skins) != 1 or len(skins[0].get("joints", [])) != 65:
        raise ValueError("Expected exactly one 65-joint master outfit skin.")

    source_dir = source_path.parent
    source_buffers = document.get("buffers", [])
    if len(source_buffers) != 1:
        raise ValueError(f"Expected one source buffer; found {len(source_buffers)}.")

    source_buffer = source_buffers[0]
    if "uri" not in source_buffer:
        raise ValueError("Source glTF buffer must have an external URI.")
    binary = bytearray(read_uri(source_buffer["uri"], source_dir))
    declared_length = int(source_buffer.get("byteLength", -1))
    if declared_length < 0 or len(binary) < declared_length:
        raise ValueError(
            f"Source binary is shorter than declared byteLength ({len(binary)} < {declared_length})."
        )
    binary = binary[:declared_length]

    # Embed each external image. The original binary buffer and all existing
    # bufferViews/accessors are retained; only image resource references change.
    for image in document.get("images", []):
        if "uri" not in image:
            if "bufferView" not in image:
                raise ValueError("An image has neither uri nor bufferView.")
            continue

        uri = image.pop("uri")
        image_bytes = read_uri(uri, source_dir)
        mime_type = image.get("mimeType")
        if not mime_type:
            if uri.startswith("data:"):
                mime_type = uri[5:].split(";", 1)[0]
            else:
                mime_type = mimetypes.guess_type(urlparse(uri).path)[0]
        if not mime_type:
            raise ValueError(f"Could not determine MIME type for image: {uri}")

        align4(binary)
        offset = len(binary)
        binary.extend(image_bytes)
        image["bufferView"] = len(document.setdefault("bufferViews", []))
        image["mimeType"] = mime_type
        document["bufferViews"].append({
            "buffer": 0,
            "byteOffset": offset,
            "byteLength": len(image_bytes),
        })

    align4(binary)
    document["buffers"] = [{"byteLength": len(binary)}]

    json_bytes = json.dumps(
        document, ensure_ascii=False, separators=(",", ":")
    ).encode("utf-8")
    json_bytes += b" " * ((-len(json_bytes)) % 4)

    binary_bytes = bytes(binary)
    total_length = 12 + 8 + len(json_bytes) + 8 + len(binary_bytes)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("wb") as output:
        output.write(struct.pack("<III", GLB_MAGIC, GLB_VERSION, total_length))
        output.write(struct.pack("<II", len(json_bytes), JSON_CHUNK))
        output.write(json_bytes)
        output.write(struct.pack("<II", len(binary_bytes), BIN_CHUNK))
        output.write(binary_bytes)

    # Read back the container header and ensure the output is a complete GLB.
    with output_path.open("rb") as result:
        magic, version, length = struct.unpack("<III", result.read(12))
    if magic != GLB_MAGIC or version != GLB_VERSION or length != output_path.stat().st_size:
        output_path.unlink(missing_ok=True)
        raise RuntimeError("Output GLB header validation failed.")

    print(f"Created: {output_path}")
    print(f"Size: {output_path.stat().st_size:,} bytes")
    print("Meshes: " + ", ".join(sorted(expected_meshes)))
    print("Skin joints: 65")
    print("Geometry, skin attributes, transforms, and material definitions copied without conversion.")
    print(f"Embedded images: {len(document.get('images', []))}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(
            "Usage: pack_gltf_to_glb.py <source-Male_Peasant.gltf> <output.glb>"
        )
    pack(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
