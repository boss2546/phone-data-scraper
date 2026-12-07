"""Standard AES-256-GCM AEAD & PBKDF2-HMAC-SHA256 crypto helpers via OpenSSL libcrypto."""

from __future__ import annotations

import base64
import ctypes
import ctypes.util
import glob
import hashlib
import json
import os
from typing import Optional, Tuple

MAGIC_BBEC1 = b"BBEC1"
SALT_LEN = 16
NONCE_LEN = 12
TAG_LEN = 16
PBKDF2_ITERS = 100_000

_EVP_CTRL_AEAD_SET_IVLEN = 0x9
_EVP_CTRL_AEAD_GET_TAG = 0x10
_EVP_CTRL_AEAD_SET_TAG = 0x11


def _load_libcrypto() -> ctypes.CDLL:
    candidates = [
        "/opt/homebrew/opt/openssl@3/lib/libcrypto.3.dylib",
        "/usr/local/opt/openssl@3/lib/libcrypto.3.dylib",
        ctypes.util.find_library("crypto"),
    ] + sorted(glob.glob("/opt/homebrew/Cellar/openssl@3/*/lib/libcrypto.3.dylib"))

    for path in candidates:
        if path and os.path.exists(path):
            lib = ctypes.CDLL(path)
            _configure_evp_signatures(lib)
            return lib
    raise RuntimeError("OpenSSL libcrypto shared library not found")


def _configure_evp_signatures(lib: ctypes.CDLL) -> None:
    c_int_p = ctypes.POINTER(ctypes.c_int)
    lib.EVP_CIPHER_CTX_new.argtypes = []
    lib.EVP_CIPHER_CTX_new.restype = ctypes.c_void_p
    lib.EVP_CIPHER_CTX_free.argtypes = [ctypes.c_void_p]
    lib.EVP_CIPHER_CTX_free.restype = None
    lib.EVP_aes_256_gcm.argtypes = []
    lib.EVP_aes_256_gcm.restype = ctypes.c_void_p

    lib.EVP_CIPHER_CTX_ctrl.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_void_p]
    lib.EVP_CIPHER_CTX_ctrl.restype = ctypes.c_int

    lib.EVP_EncryptInit_ex.argtypes = [
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_char_p,
        ctypes.c_char_p,
    ]
    lib.EVP_EncryptInit_ex.restype = ctypes.c_int
    lib.EVP_EncryptUpdate.argtypes = [ctypes.c_void_p, ctypes.c_void_p, c_int_p, ctypes.c_char_p, ctypes.c_int]
    lib.EVP_EncryptUpdate.restype = ctypes.c_int
    lib.EVP_EncryptFinal_ex.argtypes = [ctypes.c_void_p, ctypes.c_void_p, c_int_p]
    lib.EVP_EncryptFinal_ex.restype = ctypes.c_int

    lib.EVP_DecryptInit_ex.argtypes = [
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_char_p,
        ctypes.c_char_p,
    ]
    lib.EVP_DecryptInit_ex.restype = ctypes.c_int
    lib.EVP_DecryptUpdate.argtypes = [ctypes.c_void_p, ctypes.c_void_p, c_int_p, ctypes.c_char_p, ctypes.c_int]
    lib.EVP_DecryptUpdate.restype = ctypes.c_int
    lib.EVP_DecryptFinal_ex.argtypes = [ctypes.c_void_p, ctypes.c_void_p, c_int_p]
    lib.EVP_DecryptFinal_ex.restype = ctypes.c_int


_LIBCRYPTO: Optional[ctypes.CDLL] = None


def _libcrypto() -> ctypes.CDLL:
    global _LIBCRYPTO
    if _LIBCRYPTO is None:
        _LIBCRYPTO = _load_libcrypto()
    return _LIBCRYPTO


def derive_aes256_key(passphrase: str, salt: bytes) -> bytes:
    """Derive a 32-byte AES-256 key from operator passphrase using PBKDF2-HMAC-SHA256."""
    return hashlib.pbkdf2_hmac("sha256", passphrase.encode("utf-8"), salt, PBKDF2_ITERS, dklen=32)


def encrypt_aes256_gcm_raw(plaintext: bytes, key: bytes, nonce: bytes) -> Tuple[bytes, bytes]:
    """Encrypt bytes with AES-256-GCM and return (ciphertext, 16-byte tag)."""
    if len(key) != 32:
        raise ValueError("AES-256 key must be 32 bytes")
    if len(nonce) != NONCE_LEN:
        raise ValueError("GCM nonce must be 12 bytes")

    lib = _libcrypto()
    ctx = lib.EVP_CIPHER_CTX_new()
    if not ctx:
        raise RuntimeError("EVP_CIPHER_CTX_new failed")
    try:
        cipher = lib.EVP_aes_256_gcm()
        if lib.EVP_EncryptInit_ex(ctx, cipher, None, None, None) != 1:
            raise RuntimeError("EVP_EncryptInit_ex(cipher) failed")
        if lib.EVP_CIPHER_CTX_ctrl(ctx, _EVP_CTRL_AEAD_SET_IVLEN, len(nonce), None) != 1:
            raise RuntimeError("EVP_CIPHER_CTX_ctrl(SET_IVLEN) failed")
        if lib.EVP_EncryptInit_ex(ctx, None, None, key, nonce) != 1:
            raise RuntimeError("EVP_EncryptInit_ex(key, nonce) failed")

        out_buf = ctypes.create_string_buffer(len(plaintext) + 16)
        out_len = ctypes.c_int(0)
        if plaintext:
            if lib.EVP_EncryptUpdate(ctx, out_buf, ctypes.byref(out_len), plaintext, len(plaintext)) != 1:
                raise RuntimeError("EVP_EncryptUpdate failed")
        total = out_len.value

        fin_buf = ctypes.create_string_buffer(16)
        fin_len = ctypes.c_int(0)
        if lib.EVP_EncryptFinal_ex(ctx, fin_buf, ctypes.byref(fin_len)) != 1:
            raise RuntimeError("EVP_EncryptFinal_ex failed")

        tag_buf = ctypes.create_string_buffer(TAG_LEN)
        if lib.EVP_CIPHER_CTX_ctrl(ctx, _EVP_CTRL_AEAD_GET_TAG, TAG_LEN, tag_buf) != 1:
            raise RuntimeError("EVP_CIPHER_CTX_ctrl(GET_TAG) failed")

        ciphertext = out_buf.raw[:total] + fin_buf.raw[: fin_len.value]
        return ciphertext, tag_buf.raw[:TAG_LEN]
    finally:
        lib.EVP_CIPHER_CTX_free(ctx)


def decrypt_aes256_gcm_raw(ciphertext: bytes, tag: bytes, key: bytes, nonce: bytes) -> Optional[bytes]:
    """Decrypt & verify AES-256-GCM ciphertext. Returns None if auth tag/key fails."""
    if len(key) != 32 or len(nonce) != NONCE_LEN or len(tag) != TAG_LEN:
        return None

    lib = _libcrypto()
    ctx = lib.EVP_CIPHER_CTX_new()
    if not ctx:
        return None
    try:
        cipher = lib.EVP_aes_256_gcm()
        if lib.EVP_DecryptInit_ex(ctx, cipher, None, None, None) != 1:
            return None
        if lib.EVP_CIPHER_CTX_ctrl(ctx, _EVP_CTRL_AEAD_SET_IVLEN, len(nonce), None) != 1:
            return None
        if lib.EVP_DecryptInit_ex(ctx, None, None, key, nonce) != 1:
            return None

        out_buf = ctypes.create_string_buffer(len(ciphertext) + 16)
        out_len = ctypes.c_int(0)
        if ciphertext:
            if lib.EVP_DecryptUpdate(ctx, out_buf, ctypes.byref(out_len), ciphertext, len(ciphertext)) != 1:
                return None
        total = out_len.value

        tag_buf = ctypes.create_string_buffer(tag, TAG_LEN)
        if lib.EVP_CIPHER_CTX_ctrl(ctx, _EVP_CTRL_AEAD_SET_TAG, TAG_LEN, tag_buf) != 1:
            return None

        fin_buf = ctypes.create_string_buffer(16)
        fin_len = ctypes.c_int(0)
        if lib.EVP_DecryptFinal_ex(ctx, fin_buf, ctypes.byref(fin_len)) != 1:
            return None

        return out_buf.raw[:total] + fin_buf.raw[: fin_len.value]
    finally:
        lib.EVP_CIPHER_CTX_free(ctx)


def encrypt_packet_envelope(plaintext: bytes, passphrase: str) -> bytes:
    """Wrap plaintext payload in binary BBEC1 AES-256-GCM envelope."""
    if not passphrase:
        raise ValueError("Passphrase cannot be empty")
    salt = os.urandom(SALT_LEN)
    nonce = os.urandom(NONCE_LEN)
    key = derive_aes256_key(passphrase, salt)
    ct, tag = encrypt_aes256_gcm_raw(plaintext, key, nonce)
    return MAGIC_BBEC1 + salt + nonce + tag + ct


def detect_encrypted_envelope(raw_bytes: bytes) -> Optional[str]:
    """Identify known encrypted wire envelopes (without decrypting)."""
    min_bin_len = len(MAGIC_BBEC1) + SALT_LEN + NONCE_LEN + TAG_LEN
    if raw_bytes.startswith(MAGIC_BBEC1) and len(raw_bytes) >= min_bin_len:
        return "AES-256-GCM (BBEC1)"

    stripped = raw_bytes.lstrip()
    if stripped.startswith(b"{") and b"mims_enc" in stripped[:128]:
        try:
            obj = json.loads(stripped.decode("utf-8"))
            if isinstance(obj, dict) and obj.get("mims_enc") == "AES-256-GCM-V1":
                return "AES-256-GCM (JSON)"
        except (UnicodeDecodeError, json.JSONDecodeError):
            pass
    return None


def try_decrypt_envelope(raw_bytes: bytes, passphrase: str) -> Tuple[Optional[bytes], Optional[str]]:
    """
    Attempt to decrypt an encrypted wire envelope with `passphrase`.
    Returns (plaintext_bytes, cipher_label) on success, or (None, detected_cipher_label) on failure/no key.
    """
    cipher_label = detect_encrypted_envelope(raw_bytes)
    if cipher_label is None:
        return None, None
    if not passphrase:
        return None, cipher_label

    if cipher_label == "AES-256-GCM (BBEC1)":
        off = len(MAGIC_BBEC1)
        salt = raw_bytes[off : off + SALT_LEN]
        off += SALT_LEN
        nonce = raw_bytes[off : off + NONCE_LEN]
        off += NONCE_LEN
        tag = raw_bytes[off : off + TAG_LEN]
        off += TAG_LEN
        ct = raw_bytes[off:]
        key = derive_aes256_key(passphrase, salt)
        plain = decrypt_aes256_gcm_raw(ct, tag, key, nonce)
        return plain, cipher_label

    if cipher_label == "AES-256-GCM (JSON)":
        try:
            obj = json.loads(raw_bytes.lstrip().decode("utf-8"))
            salt = base64.b64decode(obj["salt_b64"])
            nonce = base64.b64decode(obj["nonce_b64"])
            tag = base64.b64decode(obj["tag_b64"])
            ct = base64.b64decode(obj["ct_b64"])
        except Exception:
            return None, cipher_label
        key = derive_aes256_key(passphrase, salt)
        plain = decrypt_aes256_gcm_raw(ct, tag, key, nonce)
        return plain, cipher_label

    return None, cipher_label
