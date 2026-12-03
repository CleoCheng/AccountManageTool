from datetime import datetime, timedelta, timezone
from pathlib import Path

from src.backup_codes_service import (
    BackupCodesService,
    count_saved_codes,
    does_file_match_account_email,
    extract_local_part_hint_from_file_name,
    is_backup_code_file_name,
    normalize_for_storage,
    parse_backup_codes,
    scan_recent_backup_code_files,
)


def test_parse_normalize_and_count_backup_codes():
    raw = """
    Your backup codes for alice.demo01@gmail.com
    1. 1234 5678
    2. 8765 4321
    3. 23456789
    4. 1234 5678
    """
    parsed = parse_backup_codes(raw)
    assert parsed.codes == ["1234 5678", "8765 4321", "2345 6789"]
    assert parsed.detected_email == "alice.demo01@gmail.com"
    assert count_saved_codes(parsed.formatted) == 3
    assert normalize_for_storage(" 99998888 \n 7777 6666 ") == "9999 8888\n7777 6666"
    assert BackupCodesService.count_saved_codes(parsed.formatted) == 3


def test_backup_code_filename_matching_and_directory_scan(tmp_path: Path):
    assert is_backup_code_file_name("Backup-codes-alice-123.txt") is True
    assert is_backup_code_file_name("notes.txt") is False
    assert extract_local_part_hint_from_file_name("Backup-codes-alicedemo.txt") == "alicedemo"
    parsed_hint = parse_backup_codes("1112 2233\n4445 5566")
    assert does_file_match_account_email("Backup-codes-alicedemo.txt", parsed_hint, "alice.demo@gmail.com") is True

    f_match = tmp_path / "Backup-codes-alicedemo.txt"
    f_match.write_text(
        "SAVE YOUR BACKUP CODES\nalice.demo@gmail.com\n1. 1112 2233\n2. 4445 5566\n3. 7778 8899\n4. 1020 3040\n",
        encoding="utf-8",
    )
    f_other = tmp_path / "Backup-codes-someoneelse.txt"
    f_other.write_text("someone@gmail.com\n9999 0000\n1212 3434\n5656 7878\n9090 1212\n", encoding="utf-8")

    match = scan_recent_backup_code_files(
        [tmp_path],
        datetime.now(timezone.utc) - timedelta(hours=1),
        expected_account_email="alice.demo@gmail.com",
    )
    assert match is not None
    assert match.file_name == "Backup-codes-alicedemo.txt"
    assert match.parsed.codes == ["1112 2233", "4445 5566", "7778 8899", "1020 3040"]
