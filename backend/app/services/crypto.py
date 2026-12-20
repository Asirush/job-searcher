from __future__ import annotations

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

from app.config import get_settings


class EncryptionError(RuntimeError):
    """Raised when token encryption/decryption cannot be completed."""


def _get_fernet() -> Fernet:
    raw_key = get_settings().token_encryption_key.strip()
    if not raw_key:
        raise EncryptionError(
            "TOKEN_ENCRYPTION_KEY is not configured in .env. Generate one with: "
            'python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"'
        )
    try:
        return Fernet(raw_key.encode("utf-8"))
    except ValueError:
        # Allow arbitrary passphrase by deriving a valid 32-byte urlsafe Fernet key
        derived = base64.urlsafe_b64encode(hashlib.sha256(raw_key.encode("utf-8")).digest())
        return Fernet(derived)


def encrypt_secret(plaintext: str) -> str:
    return _get_fernet().encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: str) -> str:
    try:
        return _get_fernet().decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise EncryptionError(
            "Failed to decrypt stored OAuth token. Check that TOKEN_ENCRYPTION_KEY matches the key used when connecting."
        ) from exc
