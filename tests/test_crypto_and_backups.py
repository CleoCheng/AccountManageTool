import json
from pathlib import Path
import pytest

from src.crypto_service import AGBAK_PREFIX, CIPHER_PREFIX, CryptoService
from src.db_service import DatabaseService


def test_crypto_dpapi_password_and_portable_roundtrip():
    cs = CryptoService()
    assert cs.is_unlocked is False

    wrapped_dpapi, mode = cs.initialize_new_dpapi_dek()
    assert mode == "dpapi"
    assert cs.is_unlocked is True

    cipher = cs.encrypt("SuperSecret#2026")
    assert cipher.startswith(CIPHER_PREFIX)
    assert cs.decrypt(cipher) == "SuperSecret#2026"
    assert cs.decrypt("plain_legacy_value") == "plain_legacy_value"

    # Re-open from DPAPI wrapped DEK
    cs2 = CryptoService()
    assert cs2.unlock_with_dpapi(wrapped_dpapi) is True
    assert cs2.decrypt(cipher) == "SuperSecret#2026"

    # Wrap with master password -> lock -> wrong pwd fails -> right pwd unlocks
    wrapped_pw, salt_pw = cs2.wrap_current_dek_with_password("VaultPass#99")
    cs2.lock()
    assert cs2.is_unlocked is False
    with pytest.raises(PermissionError):
        cs2.encrypt("should_fail")

    assert cs2.unlock_with_password("wrong", wrapped_pw, salt_pw) is False
    assert cs2.unlock_with_password("VaultPass#99", wrapped_pw, salt_pw) is True
    assert cs2.decrypt(cipher) == "SuperSecret#2026"

    # Portable AGBAK1 package encryption
    raw_json = json.dumps({"accounts": [{"email": "a@gmail.com"}]}, ensure_ascii=False)
    agbak = CryptoService.encrypt_portable_string(raw_json, "Transfer#2026")
    assert agbak.startswith(AGBAK_PREFIX)
    assert CryptoService.decrypt_portable_string(agbak, "Transfer#2026") == raw_json

    with pytest.raises(ValueError):
        CryptoService.decrypt_portable_string(agbak, "WrongPwd#123")
    with pytest.raises(ValueError):
        CryptoService.decrypt_portable_string("NOT_AGBAK", "Transfer#2026")


def test_db_master_password_and_agbak_portable_backup(tmp_path: Path):
    db_file1 = tmp_path / "vault1" / "accounts.db"
    svc1 = DatabaseService(db_file1)

    g_acc = svc1.save_account_dto(
        {
            "platform": "google",
            "email": "alpha_test@gmail.com",
            "password": "GooPass#123",
            "recoveryEmail": "rec_alpha@outlook.com",
            "twoFaSecret": "JBSWY3DPEHPK3PXP",
            "backupCodes": "1234 5678\n8765 4321",
            "browserProxy": "127.0.0.1:7890",
            "googleProxyEnabled": False,
        }
    )
    assert g_acc["id"] > 0

    svc1.set_master_password_dto("AdminLock#2026")
    assert svc1.get_app_settings_dto()["authMode"] == "password"

    # Fresh DB instance starts locked until password unlocked
    svc1_reloaded = DatabaseService(db_file1)
    assert svc1_reloaded.get_app_settings_dto()["isUnlocked"] is False
    assert svc1_reloaded.unlock_master_password_dto("wrong_pass") is False
    assert svc1_reloaded.unlock_master_password_dto("AdminLock#2026") is True

    items = svc1_reloaded.get_all_account_dtos()
    assert len(items) == 1
    assert items[0]["password"] == "GooPass#123"
    assert items[0]["backupCodes"] == "1234 5678\n8765 4321"

    svc1_reloaded.disable_master_password_dto("AdminLock#2026")
    assert svc1_reloaded.get_app_settings_dto()["authMode"] == "dpapi"

    # Export portable .agbak and restore into clean DB2
    agbak = svc1_reloaded.export_portable_backup_dto("Portable#888")
    svc2 = DatabaseService(tmp_path / "vault2" / "accounts.db")
    res = svc2.import_portable_backup_dto(agbak, "Portable#888", "overwrite")
    assert res["inserted"] == 1
    assert len(svc2.get_all_account_dtos()) == 1
    assert svc2.get_all_account_dtos()[0]["email"] == "alpha_test@gmail.com"

    # Re-importing with duplicateStrategy="skip" skips duplicate email
    res2 = svc2.import_portable_backup_dto(agbak, "Portable#888", "skip")
    assert res2["skipped"] == 1
    assert res2["inserted"] == 0
