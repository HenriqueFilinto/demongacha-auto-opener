"""Build a release .zip package for DemonGacha Auto Opener."""

import json
from pathlib import Path
import runpy
import zipfile

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = ROOT / "manifest.json"
GENERATE_ICONS_PATH = Path(__file__).resolve().parent / "generate_icons.py"
INCLUDE_FILES = ("manifest.json", "README.md")
INCLUDE_DIRS = ("icons", "src")
SKIP_NAMES = {".DS_Store", "Thumbs.db", "__pycache__"}


def collect_manifest_assets(manifest: dict) -> list[str]:
    assets: list[str] = []
    icons = manifest.get("icons") or {}
    assets.extend(icons.values())
    action = manifest.get("action") or {}
    if action.get("default_popup"):
        assets.append(action["default_popup"])
    if isinstance(action.get("default_icon"), dict):
        assets.extend(action["default_icon"].values())
    bg = manifest.get("background") or {}
    if bg.get("service_worker"):
        assets.append(bg["service_worker"])
    for cs in manifest.get("content_scripts") or []:
        assets.extend(cs.get("js") or [])
        assets.extend(cs.get("css") or [])
    return sorted(set(assets))


def ensure_icons_exist() -> None:
    expected = [ROOT / "icons" / f"icon-{size}.png" for size in (16, 48, 128)]
    if any(not p.is_file() for p in expected):
        runpy.run_path(str(GENERATE_ICONS_PATH), run_name="__main__")


def build_zip() -> Path:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    version = manifest["version"]
    ensure_icons_exist()

    dist_dir = ROOT / "dist"
    dist_dir.mkdir(parents=True, exist_ok=True)
    zip_path = dist_dir / f"demongacha-auto-opener-v{version}.zip"

    entries: list[tuple[Path, str]] = []
    for rel in INCLUDE_FILES:
        src = ROOT / rel
        if not src.is_file():
            raise FileNotFoundError(f"Required package file missing: {rel}")
        entries.append((src, rel))

    for dir_name in INCLUDE_DIRS:
        base = ROOT / dir_name
        if not base.is_dir():
            raise FileNotFoundError(f"Required package directory missing: {dir_name}")
        for path in sorted(base.rglob("*")):
            if not path.is_file():
                continue
            if any(part in SKIP_NAMES for part in path.parts):
                continue
            entries.append((path, path.relative_to(ROOT).as_posix()))

    archived_names = {arcname for _, arcname in entries}
    for asset in collect_manifest_assets(manifest):
        if asset not in archived_names:
            raise FileNotFoundError(f"Manifest asset missing from package: {asset}")

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for src, arcname in entries:
            zf.write(src, arcname)

    print(f"Packaged {zip_path} ({len(entries)} files, {zip_path.stat().st_size} bytes)")
    return zip_path


if __name__ == "__main__":
    build_zip()
