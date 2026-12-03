"""Manages version-isolated extraction of the MIT google-qr-sms-helper MV3 Chrome extension."""

from __future__ import annotations

from pathlib import Path
import shutil

EXTENSION_FOLDER_NAME = "google-qr-sms-helper"
EXTENSION_VERSION = "1.7.3"
REQUIRED_FILES = (
    "manifest.json",
    "background.js",
    "content.js",
    "ua_spoof.js",
    "LICENSE",
)

_BUNDLED_SOURCE_DIR = (
    Path(__file__).resolve().parent / "extensions" / EXTENSION_FOLDER_NAME
)


def get_extension_root_directory(data_directory: str | Path) -> Path:
    if not data_directory or not str(data_directory).strip():
        raise ValueError("data_directory cannot be empty.")
    return Path(data_directory).resolve() / "extensions" / EXTENSION_FOLDER_NAME


def get_extension_directory(data_directory: str | Path) -> Path:
    return get_extension_root_directory(data_directory) / EXTENSION_VERSION


def _cleanup_stale_versions(root_dir: Path, active_version: str) -> None:
    try:
        if not root_dir.is_dir():
            return
        for entry in root_dir.iterdir():
            if entry.is_dir() and entry.name.lower() != active_version.lower():
                shutil.rmtree(entry, ignore_errors=True)
            elif entry.is_file():
                try:
                    entry.unlink()
                except OSError:
                    pass
    except Exception:
        pass


def ensure_extracted(data_directory: str | Path) -> str:
    """Ensure v1.7.3 google-qr-sms-helper files are extracted cleanly into data_dir/extensions."""
    root_dir = get_extension_root_directory(data_directory)
    target_dir = root_dir / EXTENSION_VERSION
    target_dir.mkdir(parents=True, exist_ok=True)

    for fname in REQUIRED_FILES:
        src = _BUNDLED_SOURCE_DIR / fname
        if not src.is_file():
            raise FileNotFoundError(f"Missing bundled QR-SMS helper file: {src}")
        desired = src.read_bytes()
        dest = target_dir / fname
        needs_write = True
        if dest.is_file():
            try:
                needs_write = dest.read_bytes() != desired
            except OSError:
                needs_write = True
        if needs_write:
            dest.write_bytes(desired)

    _cleanup_stale_versions(root_dir, EXTENSION_VERSION)
    return str(target_dir)


def is_extracted_and_valid(data_directory: str | Path) -> bool:
    if not data_directory:
        return False
    try:
        target = get_extension_directory(data_directory)
        if not target.is_dir():
            return False
        for fname in REQUIRED_FILES:
            if not (target / fname).is_file():
                return False
        manifest_text = (target / "manifest.json").read_text(encoding="utf-8", errors="ignore")
        return '"manifest_version"' in manifest_text
    except Exception:
        return False
