"""DPAPI, Master Password, AES-256-GCM field encryption & AGBAK1 portable backup cryptography.

Wire format is byte-for-byte compatible with AccountManager.Services.CryptoService:
- DPAPI entropy: UTF-8 "AccountManager.GoogleRtGcp.v1" (CurrentUser scope)
- PBKDF2: HMAC-SHA256, 120,000 iterations, 32-byte key
- AES-256-GCM packed binary: [12-byte nonce][16-byte tag][ciphertext]
- DB field format: "enc1:" + base64(packed)
- Portable backup format: "AGBAK1:" + base64(salt16) + ":" + base64(packed)
"""

from __future__ import annotations

import base64
import ctypes
from ctypes import wintypes
import hashlib
import os
import threading
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

DPAPI_ENTROPY = b"AccountManager.GoogleRtGcp.v1"
PBKDF2_ITERATIONS = 120_000
CIPHER_PREFIX = "enc1:"
AGBAK_PREFIX = "AGBAK1:"


class _DataBlob(ctypes.Structure):
    _fields_ = [
        ("cbData", wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_ubyte)),
    ]


def _make_blob(data: bytes) -> tuple[_DataBlob, ctypes.Array | None]:
    if not data:
        return _DataBlob(0, None), None
    buf = (ctypes.c_ubyte * len(data)).from_buffer_copy(data)
    return _DataBlob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_ubyte))), buf


def _dpapi_protect(plain_bytes: bytes, entropy: bytes = DPAPI_ENTROPY) -> bytes:
    if os.name != "nt":
        raise RuntimeError("Windows DPAPI is only supported on Windows.")
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    in_blob, _in_buf = _make_blob(plain_bytes)
    ent_blob, _ent_buf = _make_blob(entropy)
    out_blob = _DataBlob()
    ok = crypt32.CryptProtectData(
        ctypes.byref(in_blob),
        None,
        ctypes.byref(ent_blob),
        None,
        None,
        0x01,  # CRYPTPROTECT_UI_FORBIDDEN
        ctypes.byref(out_blob),
    )
    if not ok:
        raise OSError(ctypes.GetLastError(), "DPAPI CryptProtectData failed")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        if out_blob.pbData:
            kernel32.LocalFree(out_blob.pbData)


def _dpapi_unprotect(protected_bytes: bytes, entropy: bytes = DPAPI_ENTROPY) -> bytes:
    if os.name != "nt":
        raise RuntimeError("Windows DPAPI is only supported on Windows.")
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    in_blob, _in_buf = _make_blob(protected_bytes)
    ent_blob, _ent_buf = _make_blob(entropy)
    out_blob = _DataBlob()
    ok = crypt32.CryptUnprotectData(
        ctypes.byref(in_blob),
        None,
        ctypes.byref(ent_blob),
        None,
        None,
        0x01,  # CRYPTPROTECT_UI_FORBIDDEN
        ctypes.byref(out_blob),
    )
    if not ok:
        raise OSError(ctypes.GetLastError(), "DPAPI CryptUnprotectData failed")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        if out_blob.pbData:
            kernel32.LocalFree(out_blob.pbData)


def _derive_pbkdf2_key(password: str, salt: bytes) -> bytearray:
    raw = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        PBKDF2_ITERATIONS,
        dklen=32,
    )
    return bytearray(raw)


def _zero_bytearray(buf: bytearray | None) -> None:
    if buf is None:
        return
    for i in range(len(buf)):
        buf[i] = 0


def encrypt_bytes_aes_gcm(plain_bytes: bytes, key: bytes | bytearray) -> bytes:
    """Pack AES-256-GCM output as [12-byte nonce][16-byte tag][ciphertext]."""
    nonce = os.urandom(12)
    cipher_and_tag = AESGCM(bytes(key)).encrypt(nonce, plain_bytes, None)
    ciphertext = cipher_and_tag[:-16]
    tag = cipher_and_tag[-16:]
    return nonce + tag + ciphertext


def decrypt_bytes_aes_gcm(packed: bytes, key: bytes | bytearray) -> bytes:
    """Decrypt [12-byte nonce][16-byte tag][ciphertext] AES-256-GCM payload."""
    if len(packed) < 28:
        raise InvalidTag("密文数据过短。")
    nonce = packed[:12]
    tag = packed[12:28]
    ciphertext = packed[28:]
    return AESGCM(bytes(key)).decrypt(nonce, ciphertext + tag, None)


class CryptoService:
    """Manages DEK lifecycle (DPAPI or Master Password) and field/portable AES-256-GCM encryption."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._dek: bytearray | None = None

    @property
    def is_unlocked(self) -> bool:
        with self._lock:
            return self._dek is not None and len(self._dek) == 32

    def _ensure_unlocked_bytes(self) -> bytes:
        if self._dek is None or len(self._dek) != 32:
            raise PermissionError("数据库当前处于锁定状态，请先输入主密码解锁。")
        return bytes(self._dek)

    def initialize_new_dpapi_dek(self) -> tuple[str, str]:
        """Generate a fresh 32-byte DEK protected with CurrentUser DPAPI."""
        with self._lock:
            dek = bytearray(os.urandom(32))
            wrapped = _dpapi_protect(bytes(dek))
            _zero_bytearray(self._dek)
            self._dek = dek
            return base64.b64encode(wrapped).decode("ascii"), "dpapi"

    def unlock_with_dpapi(self, wrapped_dek_b64: str) -> bool:
        """Unlock using a DPAPI-wrapped Base64 DEK."""
        try:
            wrapped = base64.b64decode((wrapped_dek_b64 or "").strip(), validate=True)
            dek = _dpapi_unprotect(wrapped)
            if len(dek) != 32:
                return False
            with self._lock:
                _zero_bytearray(self._dek)
                self._dek = bytearray(dek)
            return True
        except Exception:
            return False

    def wrap_current_dek_with_password(self, master_password: str) -> tuple[str, str]:
        """Encrypt the current active DEK under a PBKDF2-derived key from master_password."""
        pwd = str(master_password or "")
        if not pwd.strip() or len(pwd) < 4:
            raise ValueError("主密码长度至少需要 4 位。")
        with self._lock:
            dek_bytes = self._ensure_unlocked_bytes()
            salt = os.urandom(16)
            kek = _derive_pbkdf2_key(pwd, salt)
            try:
                wrapped = encrypt_bytes_aes_gcm(dek_bytes, kek)
            finally:
                _zero_bytearray(kek)
            return (
                base64.b64encode(wrapped).decode("ascii"),
                base64.b64encode(salt).decode("ascii"),
            )

    def wrap_current_dek_with_dpapi(self) -> str:
        """Re-wrap the current active DEK under CurrentUser DPAPI."""
        with self._lock:
            dek_bytes = self._ensure_unlocked_bytes()
            wrapped = _dpapi_protect(dek_bytes)
            return base64.b64encode(wrapped).decode("ascii")

    def unlock_with_password(
        self, master_password: str, wrapped_dek_b64: str, salt_b64: str
    ) -> bool:
        """Attempt to unwrap the stored DEK with the supplied master password."""
        kek: bytearray | None = None
        try:
            salt = base64.b64decode((salt_b64 or "").strip(), validate=True)
            wrapped = base64.b64decode((wrapped_dek_b64 or "").strip(), validate=True)
            kek = _derive_pbkdf2_key(str(master_password or ""), salt)
            dek = decrypt_bytes_aes_gcm(wrapped, kek)
            if len(dek) != 32:
                return False
            with self._lock:
                _zero_bytearray(self._dek)
                self._dek = bytearray(dek)
            return True
        except Exception:
            return False
        finally:
            _zero_bytearray(kek)

    def lock(self) -> None:
        """Zero and release the active in-memory DEK."""
        with self._lock:
            _zero_bytearray(self._dek)
            self._dek = None

    def encrypt(self, plain_text: str | None) -> str:
        """Encrypt non-empty plaintext into 'enc1:<base64>' format."""
        if not plain_text:
            return ""
        with self._lock:
            dek_bytes = self._ensure_unlocked_bytes()
            packed = encrypt_bytes_aes_gcm(str(plain_text).encode("utf-8"), dek_bytes)
            return CIPHER_PREFIX + base64.b64encode(packed).decode("ascii")

    def decrypt(self, cipher_text: str | None) -> str:
        """Decrypt 'enc1:<base64>' values; pass unencrypted strings through unchanged."""
        if not cipher_text:
            return ""
        raw = str(cipher_text)
        if not raw.startswith(CIPHER_PREFIX):
            return raw
        with self._lock:
            dek_bytes = self._ensure_unlocked_bytes()
            packed = base64.b64decode(raw[len(CIPHER_PREFIX) :], validate=True)
            plain_bytes = decrypt_bytes_aes_gcm(packed, dek_bytes)
            return plain_bytes.decode("utf-8")

    @staticmethod
    def encrypt_portable_string(plain_json: str, backup_password: str) -> str:
        """Encrypt JSON text into a cross-machine portable AGBAK1 string."""
        pwd = str(backup_password or "")
        if not pwd.strip() or len(pwd) < 4:
            raise ValueError("备份加密密码至少需要 4 位。")
        salt = os.urandom(16)
        key = _derive_pbkdf2_key(pwd, salt)
        try:
            cipher = encrypt_bytes_aes_gcm(str(plain_json).encode("utf-8"), key)
        finally:
            _zero_bytearray(key)
        return (
            f"{AGBAK_PREFIX}{base64.b64encode(salt).decode('ascii')}:"
            f"{base64.b64encode(cipher).decode('ascii')}"
        )

    @staticmethod
    def decrypt_portable_string(package_content: str, backup_password: str) -> str:
        """Decrypt an AGBAK1 cross-machine backup string using backup_password."""
        trimmed = str(package_content or "").strip()
        if not trimmed.startswith(AGBAK_PREFIX):
            raise ValueError("不是有效的跨电脑加密备份包 (.agbak) 格式。")
        parts = trimmed.split(":")
        if len(parts) != 3:
            raise ValueError("备份包文件结构已损坏。")
        salt = base64.b64decode(parts[1], validate=True)
        cipher = base64.b64decode(parts[2], validate=True)
        key = _derive_pbkdf2_key(str(backup_password or ""), salt)
        try:
            plain = decrypt_bytes_aes_gcm(cipher, key)
            return plain.decode("utf-8")
        except InvalidTag as exc:
            raise ValueError("备份密码错误或备份文件已被篡改。") from exc
        finally:
            _zero_bytearray(key)
