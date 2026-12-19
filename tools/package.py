#!/usr/bin/env python3
"""Build a clean, loadable WheelSeek release directory and zip under dist/.

Usage (from the WheelSeek directory):
    python tools/package.py
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
OUTPUT_ROOT = ROOT / "dist"
FIXED_TIMESTAMP = (2026, 12, 20, 0, 0, 0)

CORE_FILES = [
    "manifest.json",
    "shared.js",
    "content.js",
    "popup.html",
    "popup.css",
    "popup.js",
    "README.md",
    "README.en.md",
    "DEVELOPMENT.md",
    "THIRD_PARTY_NOTICES.md",
    "LICENSE",
]


def load_version() -> str:
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    version = manifest["version"]
    shared = (ROOT / "shared.js").read_text(encoding="utf-8")
    match = re.search(r"const VERSION = '([^']+)';", shared)
    if not match or match.group(1) != version:
        raise SystemExit(f"Version mismatch: manifest={version!r}, shared={match.group(1) if match else None!r}")
    return version


def collect_files() -> list[Path]:
    paths: list[Path] = [ROOT / name for name in CORE_FILES]
    paths.extend(sorted((ROOT / "icons").glob("icon*.png")))
    paths.extend(sorted((ROOT / "_locales").glob("*/messages.json")))
    paths.extend(sorted((ROOT / "docs").glob("*.png")))
    paths.extend(sorted((ROOT / "docs" / "en").glob("*.png")))
    missing = [str(path.relative_to(ROOT)) for path in paths if not path.is_file()]
    if missing:
        raise SystemExit(f"Missing required files: {', '.join(missing)}")
    # Keep the release free of tests, tooling, caches and transient screenshots.
    for path in paths:
        relative = path.relative_to(ROOT)
        if any(part in {"tests", "tools", "__pycache__", ".DS_Store"} for part in relative.parts):
            raise SystemExit(f"Unexpected build input: {relative}")
    return sorted(paths, key=lambda path: str(path.relative_to(ROOT)))


def reset_directory(target: Path) -> None:
    resolved = target.resolve()
    if resolved.parent != OUTPUT_ROOT.resolve() or not resolved.name.startswith("WheelSeek-"):
        raise RuntimeError(f"Refusing to reset unexpected directory: {resolved}")
    if resolved.exists():
        shutil.rmtree(resolved)
    resolved.mkdir(parents=True)


def main() -> None:
    version = load_version()
    files = collect_files()
    stem = f"WheelSeek-{version}"
    OUTPUT_ROOT.mkdir(parents=True, exist_ok=True)
    release_dir = OUTPUT_ROOT / stem
    archive_path = OUTPUT_ROOT / f"{stem}.zip"
    checksum_path = OUTPUT_ROOT / f"{stem}.zip.sha256"

    reset_directory(release_dir)
    for source in files:
        destination = release_dir / source.relative_to(ROOT)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, destination)

    archive_path.unlink(missing_ok=True)
    with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for source in files:
            arcname = str(source.relative_to(ROOT)).replace("\\", "/")
            data = source.read_bytes()
            info = zipfile.ZipInfo(arcname, date_time=FIXED_TIMESTAMP)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = (0o100644 & 0xFFFF) << 16
            archive.writestr(info, data)

    digest = hashlib.sha256(archive_path.read_bytes()).hexdigest()
    checksum_path.write_text(f"{digest}  {archive_path.name}\n", encoding="utf-8")

    with zipfile.ZipFile(archive_path) as archive:
        names = archive.namelist()
        if "manifest.json" not in names:
            raise SystemExit("Archive must have manifest.json at its root")
        if any(name.startswith(("tests/", "tools/")) for name in names):
            raise SystemExit("Release archive unexpectedly includes tests or tools")
        manifest = json.loads(archive.read("manifest.json").decode("utf-8"))
        default_locale = manifest.get("default_locale")
        if default_locale and f"_locales/{default_locale}/messages.json" not in names:
            raise SystemExit(f"Missing default locale messages: {default_locale}")
        for icon_path in manifest["icons"].values():
            if icon_path not in names:
                raise SystemExit(f"Missing declared icon in archive: {icon_path}")

    print(f"Release directory : {release_dir} ({len(files)} files)")
    print(f"Release archive   : {archive_path} ({archive_path.stat().st_size:,} bytes)")
    print(f"SHA-256           : {digest}")
    print(f"Checksum file     : {checksum_path}")


if __name__ == "__main__":
    main()
