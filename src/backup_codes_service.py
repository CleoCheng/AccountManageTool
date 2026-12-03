"""Google 8-digit Backup Codes parser, normalizer, and Downloads file scanner."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import time
from typing import Iterable

GOOGLE_BACKUP_CODES_PAGE_URL = "https://myaccount.google.com/two-step-verification/backup-codes"
MAX_BACKUP_FILE_SIZE_BYTES = 64 * 1024

_EIGHT_DIGIT_CODE_RE = re.compile(r"(?<!\d)(\d{4})[ \t\-]?(\d{4})(?!\d)")
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b")
_BACKUP_FILENAME_RE = re.compile(r"(?:backup[\-_ ]?codes?|备用验证码|备用码|安全码)", re.IGNORECASE)
_YYYYMMDD_RE = re.compile(r"^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$")
_EXPLICIT_DATE_RE = re.compile(
    r"(?:\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+(?:19|20)\d{2}\b|"
    r"\b(?:19|20)\d{2}[-/年]\d{1,2}[-/月]\d{1,2}日?\b)",
    re.IGNORECASE,
)
_GLUED_PAIR_RE = re.compile(r"(?<!\d)(\d{4})[ \t]+(\d{4})(\d{4})[ \t]+(\d{4})(?!\d)")
_USED_LINE_RE = re.compile(r"(?:\bUSED\b|已使用|(?<![\u4e00-\u9fff])已用)", re.IGNORECASE)
_DUP_SUFFIX_RE = re.compile(r"\s*\(\d+\)$")


@dataclass(frozen=True)
class BackupCodesParseResult:
    codes: list[str]
    formatted: str
    detected_email: str | None


@dataclass(frozen=True)
class BackupCodeFileMatch:
    file_path: str
    file_name: str
    file_key: str
    last_write_time_utc: datetime
    parsed: BackupCodesParseResult
    email_matched: bool


def _remove_phantom_bridge_codes(codes: list[str]) -> list[str]:
    if len(codes) <= 10:
        return codes

    parts = [c.split(" ") for c in codes]
    filtered: list[str] = []
    for i, code in enumerate(codes):
        if len(parts[i]) != 2:
            filtered.append(code)
            continue
        x, y = parts[i]
        has_left = False
        has_right = False
        for j, p in enumerate(parts):
            if j == i or len(p) != 2:
                continue
            if p[1] == x:
                has_left = True
            if p[0] == y:
                has_right = True
            if has_left and has_right:
                break
        if not (has_left and has_right):
            filtered.append(code)

    return filtered if 4 <= len(filtered) < len(codes) else codes


def parse_backup_codes(raw_text: str | None) -> BackupCodesParseResult:
    """Parse Google 8-digit backup codes while excluding dates, phone numbers, and USED codes."""
    if not raw_text or not str(raw_text).strip():
        return BackupCodesParseResult([], "", None)

    detected_email: str | None = None
    seen: set[str] = set()
    codes: list[str] = []

    lines = str(raw_text).replace("\r\n", "\n").replace("\r", "\n").split("\n")
    for raw_line in lines:
        line = raw_line.strip()
        if not line:
            continue

        if detected_email is None:
            em = _EMAIL_RE.search(line)
            if em:
                detected_email = em.group(0).strip().lower()

        line = _EXPLICIT_DATE_RE.sub(" ", line)
        for _ in range(5):
            if not _GLUED_PAIR_RE.search(line):
                break
            line = _GLUED_PAIR_RE.sub(r"\1 \2 \3 \4", line)

        search_pos = 0
        while search_pos < len(line):
            m = _EIGHT_DIGIT_CODE_RE.search(line, search_pos)
            if not m:
                break

            part1, part2 = m.group(1), m.group(2)
            compact = part1 + part2
            match_start = m.start()
            match_end = m.end()
            after_first = m.end(1)

            if _YYYYMMDD_RE.match(compact):
                search_pos = max(search_pos + 1, after_first)
                continue

            if (match_start > 0 and line[match_start - 1] in ("-", "+")) or (
                match_end < len(line) and line[match_end] == "-"
            ):
                search_pos = max(search_pos + 1, match_end)
                continue

            search_pos = match_end

            next_match = _EIGHT_DIGIT_CODE_RE.search(line, match_end)
            slice_end = next_match.start() if next_match else len(line)
            trailing_segment = line[match_end:slice_end]
            if _USED_LINE_RE.search(trailing_segment):
                continue

            formatted = f"{part1} {part2}"
            if formatted not in seen:
                seen.add(formatted)
                codes.append(formatted)

    if len(codes) > 10:
        codes = _remove_phantom_bridge_codes(codes)

    joined = "\n".join(codes) if codes else ""
    return BackupCodesParseResult(codes, joined, detected_email)


def normalize_for_storage(raw_text: str | None) -> str:
    """Normalize pasted or captured backup codes into newline-delimited 'XXXX XXXX' lines."""
    if not raw_text or not str(raw_text).strip():
        return ""
    parsed = parse_backup_codes(raw_text)
    if parsed.codes:
        return parsed.formatted
    return str(raw_text).strip()


def count_saved_codes(raw_text: str | None) -> int:
    """Return the count of valid 8-digit backup codes detected in text."""
    return len(parse_backup_codes(raw_text).codes)


def is_backup_code_file_name(file_name: str | None) -> bool:
    if not file_name or not str(file_name).strip():
        return False
    name = str(file_name).strip()
    if not name.lower().endswith(".txt"):
        return False
    return bool(_BACKUP_FILENAME_RE.search(name))


def extract_local_part_hint_from_file_name(file_name: str | None) -> str | None:
    if not file_name or not str(file_name).strip():
        return None
    name_no_ext = Path(str(file_name).strip()).stem
    if not name_no_ext:
        return None
    name_no_ext = _DUP_SUFFIX_RE.sub("", name_no_ext).strip()
    prefix = "backup-codes-"
    idx = name_no_ext.lower().find(prefix)
    if idx >= 0:
        hint = name_no_ext[idx + len(prefix) :].strip()
        return hint or None
    return None


def _extract_local_part(email_or_local: str | None) -> str | None:
    if not email_or_local or not str(email_or_local).strip():
        return None
    trimmed = str(email_or_local).strip().lower()
    at_idx = trimmed.find("@")
    return (trimmed[:at_idx] if at_idx > 0 else trimmed).strip()


def does_file_match_account_email(
    file_name: str | None,
    parsed: BackupCodesParseResult,
    expected_account_email: str | None,
) -> bool:
    if not expected_account_email or not str(expected_account_email).strip():
        return True

    expected = str(expected_account_email).strip().lower()
    if parsed.detected_email and parsed.detected_email.strip():
        return parsed.detected_email.strip().lower() == expected

    file_hint = _extract_local_part(extract_local_part_hint_from_file_name(file_name))
    if file_hint:
        expected_local = _extract_local_part(expected) or ""
        expected_norm = expected_local.replace(".", "")
        hint_norm = file_hint.replace(".", "")
        if hint_norm and expected_norm:
            return hint_norm == expected_norm

    return True


def _read_text_with_retry(file_path: Path) -> str | None:
    for attempt in range(3):
        try:
            return file_path.read_text(encoding="utf-8-sig")
        except UnicodeDecodeError:
            try:
                return file_path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                return None
        except OSError:
            if attempt < 2:
                time.sleep(0.12)
    return None


def try_parse_backup_code_file(
    file_path: str | Path,
    expected_account_email: str | None = None,
) -> tuple[bool, bool, BackupCodesParseResult]:
    empty = BackupCodesParseResult([], "", None)
    if not file_path:
        return False, False, empty
    path = Path(file_path)
    if not path.is_file():
        return False, False, empty
    if not is_backup_code_file_name(path.name):
        return False, False, empty
    try:
        size = path.stat().st_size
        if size <= 0 or size > MAX_BACKUP_FILE_SIZE_BYTES:
            return False, False, empty
        text = _read_text_with_retry(path)
        if not text or not text.strip():
            return False, False, empty
        parsed = parse_backup_codes(text)
        if len(parsed.codes) < 4:
            return False, False, parsed
        email_match = does_file_match_account_email(path.name, parsed, expected_account_email)
        return True, email_match, parsed
    except Exception:
        return False, False, empty


def _get_windows_downloads_folder() -> str | None:
    if os.name != "nt":
        return None
    try:
        import ctypes
        from ctypes import wintypes

        class _GUID(ctypes.Structure):
            _fields_ = [
                ("Data1", wintypes.DWORD),
                ("Data2", wintypes.WORD),
                ("Data3", wintypes.WORD),
                ("Data4", ctypes.c_ubyte * 8),
            ]

        # {374DE290-123F-4565-9164-39C4925E467B}
        folder_id = _GUID(
            0x374DE290,
            0x123F,
            0x4565,
            (ctypes.c_ubyte * 8)(0x91, 0x64, 0x39, 0xC4, 0x92, 0x5E, 0x46, 0x7B),
        )
        ppsz_path = ctypes.c_wchar_p()
        hr = ctypes.windll.shell32.SHGetKnownFolderPath(
            ctypes.byref(folder_id), 0, None, ctypes.byref(ppsz_path)
        )
        try:
            if hr == 0 and ppsz_path.value:
                return ppsz_path.value
        finally:
            if ppsz_path:
                ctypes.windll.ole32.CoTaskMemFree(ppsz_path)
    except Exception:
        return None
    return None


def get_candidate_download_directories(profile_dir: str | Path | None = None) -> list[str]:
    """Return existing download directories ordered by Chrome profile pref then OS Downloads."""
    dirs: list[str] = []
    seen_lower: set[str] = set()

    def add_dir(candidate: str | Path | None) -> None:
        if not candidate:
            return
        try:
            full = str(Path(candidate).expanduser().resolve())
            if Path(full).is_dir() and full.lower() not in seen_lower:
                seen_lower.add(full.lower())
                dirs.append(full)
        except Exception:
            pass

    if profile_dir:
        try:
            pref_path = Path(profile_dir) / "Default" / "Preferences"
            if pref_path.is_file():
                prefs = json.loads(pref_path.read_text(encoding="utf-8", errors="ignore"))
                dl_dir = ((prefs.get("download") or {}) if isinstance(prefs, dict) else {}).get(
                    "default_directory"
                )
                if isinstance(dl_dir, str) and dl_dir.strip():
                    add_dir(dl_dir.strip())
        except Exception:
            pass

    add_dir(_get_windows_downloads_folder())
    add_dir(Path.home() / "Downloads")
    return dirs


def scan_recent_backup_code_files(
    directories: Iterable[str | Path],
    since_utc: datetime,
    expected_account_email: str | None = None,
    already_processed_keys: set[str] | None = None,
) -> BackupCodeFileMatch | None:
    """Scan candidate download folders for recently written Google backup-codes TXT files."""
    if since_utc.tzinfo is None:
        since_utc = since_utc.replace(tzinfo=timezone.utc)

    candidates: list[tuple[Path, datetime, str]] = []
    for d in directories:
        if not d:
            continue
        dir_path = Path(d)
        if not dir_path.is_dir():
            continue
        try:
            for item in dir_path.iterdir():
                if not item.is_file():
                    continue
                name = item.name
                low = name.lower()
                if low.endswith(".crdownload") or low.endswith(".tmp"):
                    continue
                if not is_backup_code_file_name(name):
                    continue
                st = item.stat()
                if st.st_size <= 0 or st.st_size > MAX_BACKUP_FILE_SIZE_BYTES:
                    continue
                mtime_utc = datetime.fromtimestamp(st.st_mtime, tz=timezone.utc)
                if mtime_utc < since_utc:
                    continue
                key = f"{item}|{int(st.st_mtime * 1000)}|{st.st_size}"
                if already_processed_keys and key in already_processed_keys:
                    continue
                candidates.append((item, mtime_utc, key))
        except Exception:
            continue

    candidates.sort(key=lambda c: c[1], reverse=True)
    for item_path, mtime_utc, key in candidates:
        matched, email_matches, parsed = try_parse_backup_code_file(
            item_path, expected_account_email
        )
        if not matched or not email_matches:
            continue
        return BackupCodeFileMatch(
            file_path=str(item_path),
            file_name=item_path.name,
            file_key=key,
            last_write_time_utc=mtime_utc,
            parsed=parsed,
            email_matched=email_matches,
        )

    return None


class BackupCodesService:
    """Namespace facade matching C# ``BackupCodesService`` static helpers."""

    GOOGLE_BACKUP_CODES_PAGE_URL = GOOGLE_BACKUP_CODES_PAGE_URL
    parse_backup_codes = staticmethod(parse_backup_codes)
    normalize_for_storage = staticmethod(normalize_for_storage)
    count_saved_codes = staticmethod(count_saved_codes)
    try_parse_backup_code_file = staticmethod(try_parse_backup_code_file)
    get_candidate_download_directories = staticmethod(get_candidate_download_directories)
    scan_recent_backup_code_files = staticmethod(scan_recent_backup_code_files)

