#!/usr/bin/env python3
"""
Convert the Quaternius Ultimate RPG Items Pack FBX files to validated GLB 2.0
masters with Assimp.

Default mode is a non-destructive staging/validation run.
Use --apply only after reviewing the report. Apply mode requires every FBX to
convert and validate, and every FBX to match exactly one catalog record before
it changes any master GLB or data/items.json.

Source FBX files are never modified.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[2]
SOURCE_DIR = ROOT / "public/assets/models/items/Ultimate RPG Items Pack - Aug 2019/FBX"
MASTER_DIR = ROOT / "public/assets/models/items/masters"
CATALOG_PATH = ROOT / "data/items.json"
TMP_DIR = ROOT / "tmp/assimp-batch"
BACKUP_ROOT = ROOT / "tmp/assimp-backups"
REPORT_PATH = TMP_DIR / "latest-report.json"


def log(message: str) -> None:
    print(message, flush=True)


def normalized(value: Any) -> str:
    """Normalize a filename/name/id for exact, punctuation-insensitive matching."""
    if not isinstance(value, str):
        return ""
    return re.sub(r"[^a-z0-9]", "", value.casefold())


def run_command(command: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        check=False,
    )


def read_catalog() -> tuple[Any, list[dict[str, Any]], str]:
    if not CATALOG_PATH.is_file():
        raise RuntimeError(f"Catalog not found: {CATALOG_PATH}")

    raw = CATALOG_PATH.read_text(encoding="utf-8")
    data = json.loads(raw)

    if isinstance(data, list):
        records = data
        container_key = "root-list"
    elif isinstance(data, dict) and isinstance(data.get("items"), list):
        records = data["items"]
        container_key = "items"
    else:
        raise RuntimeError(
            "Unsupported data/items.json structure. Expected a JSON array or "
            'an object containing an "items" array. No files were changed.'
        )

    if not all(isinstance(record, dict) for record in records):
        raise RuntimeError("Catalog contains a non-object item record.")

    return data, records, container_key


def replace_records(data: Any, records: list[dict[str, Any]], key: str) -> Any:
    if key == "root-list":
        return records
    result = dict(data)
    result[key] = records
    return result


def catalog_record_match(record: dict[str, Any], source_stem: str) -> bool:
    target = normalized(source_stem)
    fields = (
        "masterSource",
        "source",
        "sourceFile",
        "source_file",
        "file",
        "filename",
        "id",
        "name",
    )

    for field in fields:
        value = record.get(field)
        if not isinstance(value, str) or not value.strip():
            continue

        candidate = value.replace("\\", "/").rsplit("/", 1)[-1]
        candidate_stem = Path(candidate).stem
        if normalized(candidate_stem) == target:
            return True

        if field in ("id", "name") and normalized(value) == target:
            return True

    return False


def find_catalog_matches(
    records: list[dict[str, Any]], source_stems: list[str]
) -> tuple[dict[str, int], list[str], list[str]]:
    matches: dict[str, int] = {}
    unmatched: list[str] = []
    ambiguous: list[str] = []

    for stem in source_stems:
        found = [
            index
            for index, record in enumerate(records)
            if catalog_record_match(record, stem)
        ]
        if len(found) == 1:
            matches[stem] = found[0]
        elif len(found) == 0:
            unmatched.append(stem)
        else:
            ambiguous.append(f"{stem}: catalog record indexes {found}")

    return matches, unmatched, ambiguous


def parse_assimp_metrics(output: str) -> dict[str, int]:
    metrics: dict[str, int] = {}
    for key in ("Meshes", "Vertices", "Faces"):
        match = re.search(rf"^\s*{key}\s*:\s*([0-9,]+)", output, re.MULTILINE)
        if match:
            metrics[key.lower()] = int(match.group(1).replace(",", ""))
    return metrics


def validate_glb(path: Path) -> tuple[bool, str, dict[str, int]]:
    try:
        with path.open("rb") as handle:
            header = handle.read(12)
        if len(header) != 12:
            return False, "GLB header is truncated", {}
        magic, version, declared_length = struct.unpack("<4sII", header)
        if magic != b"glTF":
            return False, "Invalid GLB magic header", {}
        if version != 2:
            return False, f"Expected GLB version 2; got {version}", {}
        if declared_length != path.stat().st_size:
            return False, "GLB declared length does not match file size", {}

        result = run_command(["assimp", "info", str(path)])
        if result.returncode != 0:
            return False, f"Assimp could not reimport GLB:\n{result.stdout}", {}

        metrics = parse_assimp_metrics(result.stdout)
        missing = [key for key in ("meshes", "vertices", "faces") if key not in metrics]
        if missing:
            return False, f"Assimp info did not report: {', '.join(missing)}", metrics

        if metrics["meshes"] <= 0 or metrics["vertices"] <= 0 or metrics["faces"] <= 0:
            return False, f"No usable mesh geometry reported: {metrics}", metrics

        return True, "Validated: GLB 2.0 with reimportable mesh geometry", metrics

    except Exception as exc:
        return False, f"Validation error: {exc}", {}


def write_json_atomic(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary_name = tempfile.mkstemp(
        prefix=path.name + ".",
        suffix=".tmp",
        dir=str(path.parent),
    )
    temporary_path = Path(temporary_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(data, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary_path, path)
    finally:
        if temporary_path.exists():
            temporary_path.unlink()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Convert and validate all Quaternius item FBX files with Assimp."
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Back up and install all validated GLBs, then update matching catalog records.",
    )
    args = parser.parse_args()

    TMP_DIR.mkdir(parents=True, exist_ok=True)

    report: dict[str, Any] = {
        "startedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "mode": "apply" if args.apply else "stage-only",
        "sourceDirectory": str(SOURCE_DIR.relative_to(ROOT)),
        "masterDirectory": str(MASTER_DIR.relative_to(ROOT)),
        "catalog": str(CATALOG_PATH.relative_to(ROOT)),
        "files": [],
        "counts": {},
        "unmatchedCatalogEntries": [],
        "ambiguousCatalogMatches": [],
        "errors": [],
        "applied": False,
    }

    if shutil.which("assimp") is None:
        report["errors"].append("The 'assimp' executable was not found in PATH.")
        write_json_atomic(REPORT_PATH, report)
        log("ERROR: Assimp is not installed or is not in PATH.")
        return 1

    if not SOURCE_DIR.is_dir():
        report["errors"].append(f"FBX source directory not found: {SOURCE_DIR}")
        write_json_atomic(REPORT_PATH, report)
        log(f"ERROR: FBX source directory not found: {SOURCE_DIR}")
        return 1

    sources = sorted(
        (path for path in SOURCE_DIR.rglob("*") if path.is_file() and path.suffix.casefold() == ".fbx"),
        key=lambda path: str(path).casefold(),
    )

    if not sources:
        report["errors"].append("No FBX files were found.")
        write_json_atomic(REPORT_PATH, report)
        log("ERROR: No FBX files found.")
        return 1

    stems = [source.stem for source in sources]
    duplicate_stems = sorted(
        stem for stem in set(stems) if sum(1 for item in stems if item == stem) > 1
    )
    if duplicate_stems:
        report["errors"].append(
            "Duplicate FBX basenames would collide in the master directory: "
            + ", ".join(duplicate_stems)
        )
        write_json_atomic(REPORT_PATH, report)
        log("ERROR: Duplicate FBX basenames found; no conversion or installation performed.")
        return 1

    try:
        catalog_data, catalog_records, catalog_key = read_catalog()
    except Exception as exc:
        report["errors"].append(str(exc))
        write_json_atomic(REPORT_PATH, report)
        log(f"ERROR: {exc}")
        return 1

    catalog_matches, unmatched, ambiguous = find_catalog_matches(catalog_records, stems)
    report["unmatchedCatalogEntries"] = unmatched
    report["ambiguousCatalogMatches"] = ambiguous

    timestamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    stage_dir = TMP_DIR / timestamp
    stage_dir.mkdir(parents=True, exist_ok=False)

    successful: list[tuple[Path, Path, dict[str, int]]] = []
    failed = 0

    log(f"Found {len(sources)} FBX files.")
    log(f"Staging converted GLBs in: {stage_dir}")

    for index, source in enumerate(sources, start=1):
        staged = stage_dir / f"{source.stem}.glb"
        relative_source = str(source.relative_to(ROOT))
        item_result: dict[str, Any] = {
            "source": relative_source,
            "stagedOutput": str(staged.relative_to(ROOT)),
            "status": "pending",
        }

        log(f"[{index}/{len(sources)}] {source.name}")

        conversion = run_command(
            ["assimp", "export", str(source), str(staged), "-glb2"]
        )

        if conversion.returncode != 0 or not staged.is_file():
            failed += 1
            item_result["status"] = "conversion-failed"
            item_result["details"] = conversion.stdout[-12000:]
            report["files"].append(item_result)
            log("  FAILED: Assimp export did not produce a GLB.")
            continue

        valid, details, metrics = validate_glb(staged)
        item_result["details"] = details
        item_result["metrics"] = metrics
        item_result["sizeBytes"] = staged.stat().st_size

        if not valid:
            failed += 1
            item_result["status"] = "validation-failed"
            report["files"].append(item_result)
            log(f"  FAILED: {details}")
            continue

        item_result["status"] = "validated"
        successful.append((source, staged, metrics))
        report["files"].append(item_result)
        log(
            "  OK: "
            f"{metrics['meshes']} mesh(es), "
            f"{metrics['vertices']} vertices, "
            f"{metrics['faces']} faces"
        )

    report["counts"] = {
        "fbxFound": len(sources),
        "convertedAndValidated": len(successful),
        "failed": failed,
        "catalogMatches": len(catalog_matches),
        "catalogUnmatched": len(unmatched),
        "catalogAmbiguous": len(ambiguous),
    }

    if args.apply:
        if failed:
            report["errors"].append(
                f"Apply cancelled: {failed} FBX file(s) failed conversion or validation. "
                "No master GLBs or catalog records were changed."
            )
        elif unmatched or ambiguous or len(catalog_matches) != len(sources):
            report["errors"].append(
                "Apply cancelled: every FBX must match exactly one catalog record. "
                "No master GLBs or catalog records were changed."
            )
        else:
            backup_dir = BACKUP_ROOT / timestamp
            backup_dir.mkdir(parents=True, exist_ok=False)
            backup_manifest: list[dict[str, str]] = []

            try:
                for _, staged, _ in successful:
                    destination = MASTER_DIR / staged.name
                    if destination.exists():
                        backup_path = backup_dir / "masters" / destination.name
                        backup_path.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(destination, backup_path)
                        backup_manifest.append(
                            {
                                "original": str(destination.relative_to(ROOT)),
                                "backup": str(backup_path.relative_to(ROOT)),
                            }
                        )

                catalog_backup = backup_dir / "data/items.json"
                catalog_backup.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(CATALOG_PATH, catalog_backup)
                backup_manifest.append(
                    {
                        "original": str(CATALOG_PATH.relative_to(ROOT)),
                        "backup": str(catalog_backup.relative_to(ROOT)),
                    }
                )

                MASTER_DIR.mkdir(parents=True, exist_ok=True)

                for _, staged, _ in successful:
                    destination = MASTER_DIR / staged.name
                    temporary_destination = MASTER_DIR / (destination.name + ".new")
                    shutil.copy2(staged, temporary_destination)
                    os.replace(temporary_destination, destination)

                updated_records = [dict(record) for record in catalog_records]
                for source in sources:
                    record_index = catalog_matches[source.stem]
                    record = updated_records[record_index]
                    record["masterSource"] = (
                        "public/assets/models/items/masters/" + source.stem + ".glb"
                    )

                updated_catalog = replace_records(
                    catalog_data, updated_records, catalog_key
                )
                write_json_atomic(CATALOG_PATH, updated_catalog)

                report["backupDirectory"] = str(backup_dir.relative_to(ROOT))
                report["backupManifest"] = backup_manifest
                report["applied"] = True

            except Exception as exc:
                report["errors"].append(
                    "Apply encountered an error after backups were created: "
                    f"{exc}. Review the backup directory before retrying."
                )
                report["backupDirectory"] = str(backup_dir.relative_to(ROOT))
                report["backupManifest"] = backup_manifest

    report["finishedAt"] = dt.datetime.now(dt.timezone.utc).isoformat()
    write_json_atomic(REPORT_PATH, report)

    log("")
    log("===== ASSIMP ITEM CONVERSION REPORT =====")
    log(f"FBX files found:             {report['counts']['fbxFound']}")
    log(f"Converted and validated:     {report['counts']['convertedAndValidated']}")
    log(f"Failed:                      {report['counts']['failed']}")
    log(f"Catalog matches:             {report['counts']['catalogMatches']}")
    log(f"Unmatched catalog records:   {report['counts']['catalogUnmatched']}")
    log(f"Ambiguous catalog matches:   {report['counts']['catalogAmbiguous']}")
    log(f"Report: {REPORT_PATH.relative_to(ROOT)}")

    if args.apply and report["applied"]:
        log("RESULT: All validated masters installed and catalog updated.")
        log(f"Backups: {report['backupDirectory']}")
        return 0

    if args.apply:
        log("RESULT: APPLY CANCELLED OR INCOMPLETE. No successful completion recorded.")
        for error in report["errors"]:
            log(f"  {error}")
        return 1

    log("RESULT: Stage-only run complete. No master GLBs or catalog records changed.")
    log("Review the report, then rerun the script with --apply.")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
