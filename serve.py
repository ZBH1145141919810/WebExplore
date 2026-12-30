#!/usr/bin/env python3
"""MODEL ARCHIVE server with local accounts.

Each account has its own private archive. Passwords are stored as salted
PBKDF2-SHA256 hashes and sessions use signed HttpOnly cookies. The first local
registration can claim the pre-account archive that lives in data/archive.json.

Examples:
    python serve.py                     # http://127.0.0.1:8000/
    python serve.py --lan               # also listen on the local network
    python serve.py --port 8010 --no-browser
"""
from __future__ import annotations

import argparse
import base64
import copy
import gzip
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import socket
import threading
import time
import uuid
import webbrowser
from datetime import datetime, timezone
from functools import partial
from http import HTTPStatus
from http.cookies import CookieError, SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from catalog import CatalogService

mimetypes.add_type("application/manifest+json", ".webmanifest")
from social import SocialError, SocialStore

import auto_import
import moderation
import ocr_import

ROOT = Path(__file__).resolve().parent
MAX_BODY_BYTES = 32 * 1024 * 1024
MAX_OCR_BYTES = 10 * 1024 * 1024
MAX_IMPORT_SESSION_BYTES = 128 * 1024 * 1024
IMPORT_SESSION_TTL_SECONDS = 30 * 60
IMPORT_SESSIONS: dict[str, dict] = {}
IMPORT_SESSIONS_LOCK = threading.Lock()
OCR_CONTENT_TYPES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
    "image/bmp": ".bmp",
    "image/tiff": ".tif",
}
MAX_KITS = 500
MAX_TRASH_ITEMS = 50
TRASH_TTL_SECONDS = 30 * 24 * 60 * 60
MAX_IMAGE_CHARS = 8 * 1024 * 1024
PBKDF2_ITERATIONS = 260_000
SESSION_MAX_AGE = 30 * 24 * 60 * 60
SESSION_COOKIE = "gunpla_session"
ADMIN_SESSION_COOKIE = "gunpla_admin_session"
ADMIN_SESSION_MAX_AGE = 8 * 60 * 60
ADMIN_MAX_ATTEMPTS = 6
ADMIN_ATTEMPT_WINDOW = 5 * 60
ADMIN_LOGIN_ATTEMPTS: dict[str, list[float]] = {}
ADMIN_ATTEMPT_LOCK = threading.Lock()
EMAIL_CODE_TTL = 10 * 60
EMAIL_CODE_COOLDOWN = 60
EMAIL_CODE_MAX_ATTEMPTS = 5
EMAIL_CODES: dict[str, dict] = {}
EMAIL_CODE_LOCK = threading.Lock()
PHONE_CODES: dict[str, dict] = {}
PHONE_CODE_LOCK = threading.Lock()
DEFAULT_ANNOUNCEMENT_TEXT = "本网站所有内容目前仅用于学术交流与测试，无其他商业用途！！！"
DEFAULT_ANNOUNCEMENT = {"enabled": True, "text": DEFAULT_ANNOUNCEMENT_TEXT, "duration": 5}
DEFAULT_PEOPLE = [
    {
        "id": "littlebk",
        "name": "腐乳麻酱LittleBK",
        "title": "B站模玩区 UP 主 · 测评与锐评",
        "bio": "B站模玩区UP主（UID 3546634994584404，投稿约430条），自称“15年模玩老混子”。主做低价KO/翻模、国模、机娘和特摄，以强观点、快节奏的测评与圈内锐评为主，常从价格、板件、组合度和厂家态度判断“值不值得买”。",
        "tags": ["KO 测评", "国模锐评", "机娘", "假面骑士", "高频更新", "争议体质"],
        "link": "https://space.bilibili.com/3546634994584404",
        "links": [{"label": "经典战役", "url": "https://www.bilibili.com/video/BV1hdebzTEVD/"}],
        "detail": "",
        "avatar": "/assets/people-littlebk.jpg",
        "order": 1,
    },
    {
        "id": "fangsi",
        "name": "放肆空木",
        "title": "B站模玩区 UP 主 · KO 厂商史与模型测评",
        "bio": "B站模玩区UP主（UID 34858247，投稿约403条），自称“一个热爱模型的人”。以“答辩厂商系列”为核心，42集总播放369.7万，系统梳理KO/翻模厂商背景、产品线与兴衰；兼做国模新品开箱和行业观察，内容短平快、档案化。",
        "tags": ["答辩厂商", "厂商史", "KO 模型", "国模", "竖屏短视频", "资料型"],
        "link": "https://space.bilibili.com/34858247",
        "links": [],
        "detail": "",
        "avatar": "/assets/people-fangsi.jpg",
        "order": 2,
    },
]
MAX_PEOPLE = 20
MAX_PEOPLE_DETAIL = 12000

GRADE_KEYS = {"HG", "RG", "MG", "PG", "MEGA", "EG", "SD", "OTHER"}
STATUS_KEYS = {"completed", "building", "backlog", "wishlist"}
PROGRESS_STAGES = ("素组", "打磨", "喷涂", "渗线", "水贴", "消光")
REVIEW_STATUSES = {"pending", "approved", "rejected"}


def review_status(item: object) -> str:
    if not isinstance(item, dict):
        return "approved"
    status = str(item.get("reviewStatus") or "approved")
    return status if status in REVIEW_STATUSES else "approved"


ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,80}$")
USERNAME_RE = re.compile(r"^[A-Za-z0-9_\-\u4e00-\u9fff]{2,24}$")
FRIEND_CODE_RE = re.compile(r"^[A-Za-z0-9]{4,20}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")
PHONE_RE = re.compile(r"^1[3-9]\d{9}$")
FRIEND_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
DATA_IMAGE_RE = re.compile(
    r"^data:image/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$",
    re.IGNORECASE,
)
COVER_PATH_RE = re.compile(r"^/covers/[a-zA-Z0-9._-]+\.(?:png|jpe?g|webp)$", re.IGNORECASE)
AVATAR_RE = re.compile(
    r"^data:image/(?:png|jpe?g|webp);base64,[a-z0-9+/=\s]+$",
    re.IGNORECASE,
)
MAX_AVATAR_CHARS = 1_200_000
MAX_KIT_PHOTOS = 6
MAX_KIT_PHOTO_CHARS = 1_500_000

STATIC_ASSETS = {
    "/": "index.html",
    "/index.html": "index.html",
    "/styles.css": "styles.css",
    "/app.js": "app.js",
    "/favicon.svg": "favicon.svg",
    "/admin": "admin.html",
    "/admin.html": "admin.html",
    "/admin.css": "admin.css",
    "/admin.js": "admin.js",
    "/model": "model.html",
    "/model.html": "model.html",
    "/model.css": "model.css",
    "/model.js": "model.js",
}
STATIC_GZIP_CACHE: dict[tuple[str, int, int], bytes] = {}
STATIC_GZIP_LOCK = threading.Lock()


class ApiError(Exception):
    """An error that should be shown to the API client."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def clean_text(value: object, limit: int) -> str:
    if value is None:
        return ""
    return str(value).strip()[:limit]


def normalize_person_links(raw: object) -> list[dict]:
    if isinstance(raw, str):
        raw = raw.splitlines()
    if not isinstance(raw, list):
        return []
    links = []
    for entry in raw[:8]:
        label = ""
        url = ""
        if isinstance(entry, dict):
            label = clean_text(entry.get("label"), 40)
            url = clean_text(entry.get("url"), 500)
        elif isinstance(entry, str):
            parts = entry.split("|", 1)
            if len(parts) == 2:
                label, url = clean_text(parts[0], 40), clean_text(parts[1], 500)
        if not label or not re.fullmatch(r"https?://[^\s]+", url, re.IGNORECASE):
            continue
        if not any(item["label"] == label and item["url"] == url for item in links):
            links.append({"label": label, "url": url})
    return links


def normalize_date(value: object) -> str:
    text = clean_text(value, 10)
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        return ""
    try:
        datetime.strptime(text, "%Y-%m-%d")
    except ValueError:
        return ""
    return text


def normalize_timestamp(value: object, fallback: str) -> str:
    text = clean_text(value, 64)
    if not text:
        return fallback
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return fallback
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def normalize_image(value: object) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    if len(text) > MAX_IMAGE_CHARS:
        raise ApiError(413, "封面图片过大，请压缩后再保存。")
    if text.startswith("data:image/"):
        if not DATA_IMAGE_RE.match(text):
            return ""
        return text
    if COVER_PATH_RE.match(text):
        return text[:2048]
    if re.match(r"^https?://", text, re.IGNORECASE):
        return text[:2048]
    return ""


def normalize_kit(raw: object, existing: dict | None = None) -> dict:
    if not isinstance(raw, dict):
        raise ApiError(400, "档案数据格式不正确。")

    name = clean_text(raw.get("name"), 60)
    if not name:
        raise ApiError(400, "机体名称不能为空。")

    existing = existing or {}
    kit_id = existing.get("id") or clean_text(raw.get("id"), 80)
    if not ID_RE.fullmatch(kit_id or ""):
        kit_id = f"kit-{uuid.uuid4().hex}"

    try:
        rating = int(raw.get("rating", 0) or 0)
    except (TypeError, ValueError):
        rating = 0
    rating = max(0, min(5, rating))

    raw_price = raw.get("price")
    price = None
    if raw_price not in (None, ""):
        try:
            price = max(0, min(99_999_999, round(float(raw_price), 2)))
        except (TypeError, ValueError):
            price = None

    grade = raw.get("grade") if raw.get("grade") in GRADE_KEYS else "OTHER"
    status = raw.get("status") if raw.get("status") in STATUS_KEYS else "backlog"
    created_at = existing.get("createdAt") or normalize_timestamp(raw.get("createdAt"), now_iso())

    raw_photos = raw.get("photos", existing.get("photos", []))
    photos = []
    if isinstance(raw_photos, list):
        for value in raw_photos[:MAX_KIT_PHOTOS]:
            try:
                photo = normalize_image(value)
            except ApiError:
                continue
            if not photo or len(photo) > MAX_KIT_PHOTO_CHARS:
                continue
            photos.append(photo)

    raw_progress = raw.get("progress", existing.get("progress", []))
    selected_progress = set()
    if isinstance(raw_progress, list):
        for value in raw_progress:
            stage = clean_text(value, 10)
            if stage in PROGRESS_STAGES:
                selected_progress.add(stage)
    progress = [stage for stage in PROGRESS_STAGES if stage in selected_progress]

    return {
        "id": kit_id,
        "name": name,
        "grade": grade,
        "scale": clean_text(raw.get("scale"), 12) or "无比例",
        "series": clean_text(raw.get("series"), 40),
        "status": status,
        "rating": rating,
        "progress": progress,
        "price": price,
        "purchaseDate": normalize_date(raw.get("purchaseDate")),
        "buildDate": normalize_date(raw.get("buildDate")),
        "channel": clean_text(raw.get("channel"), 30),
        "notes": clean_text(raw.get("notes"), 240),
        "image": normalize_image(raw.get("image")),
        "photos": photos,
        "createdAt": created_at,
        "updatedAt": now_iso(),
        "reviewStatus": review_status(existing if existing is not None else raw),
        "submittedAt": (existing.get("submittedAt", "") if existing else raw.get("submittedAt", "")),
        "reviewedAt": (existing.get("reviewedAt", "") if existing else raw.get("reviewedAt", "")),
        "reviewSource": (existing.get("reviewSource", "") if existing else raw.get("reviewSource", "")),
        "reviewReason": (existing.get("reviewReason", "") if existing else raw.get("reviewReason", "")),
    }


def load_json(path: Path) -> object:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def write_json_atomic(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    with temporary.open("w", encoding="utf-8") as handle:
        handle.write(text)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, path)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        PBKDF2_ITERATIONS,
        dklen=32,
    )
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algorithm, iterations_raw, salt_hex, digest_hex = stored.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        iterations = int(iterations_raw)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
    except (ValueError, AttributeError):
        return False
    actual = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        iterations,
        dklen=len(expected),
    )
    return hmac.compare_digest(actual, expected)


def mail_settings_from_env() -> dict:
    try:
        port = int(os.environ.get("GUNPLA_SMTP_PORT", "465" if os.environ.get("GUNPLA_SMTP_SSL") else "587"))
    except ValueError:
        port = 587
    return {
        "host": os.environ.get("GUNPLA_SMTP_HOST", "").strip(),
        "port": port,
        "username": os.environ.get("GUNPLA_SMTP_USER", "").strip(),
        "password": os.environ.get("GUNPLA_SMTP_PASSWORD", ""),
        "sender": os.environ.get("GUNPLA_SMTP_FROM", "").strip(),
        "ssl": os.environ.get("GUNPLA_SMTP_SSL", "").strip() not in {"", "0", "false", "False"},
    }


def send_email_notification(
    recipient: str,
    subject: str,
    body: str,
    settings: dict | None = None,
) -> bool:
    """Send a notification using configured SMTP settings."""
    recipient = str(recipient or "").strip()
    if not recipient or not EMAIL_RE.fullmatch(recipient):
        return False
    settings = settings if isinstance(settings, dict) else mail_settings_from_env()
    host = str(settings.get("host") or "").strip()
    sender = str(settings.get("sender") or "").strip()
    if not host or not sender:
        return False
    try:
        port = int(settings.get("port") or (465 if settings.get("ssl") else 587))
    except (TypeError, ValueError):
        port = 587
    user = str(settings.get("username") or "").strip()
    password = str(settings.get("password") or "")
    use_ssl = bool(settings.get("ssl"))
    try:
        import smtplib
        import ssl
        from email.message import EmailMessage

        message = EmailMessage()
        message["From"] = sender
        message["To"] = recipient
        message["Subject"] = subject
        message.set_content(body)

        if use_ssl:
            client = smtplib.SMTP_SSL(host, port, timeout=10, context=ssl.create_default_context())
        else:
            client = smtplib.SMTP(host, port, timeout=10)
        try:
            if not use_ssl:
                client.starttls(context=ssl.create_default_context())
            if user:
                client.login(user, password)
            client.send_message(message)
        finally:
            try:
                client.quit()
            except Exception:
                pass
        return True
    except Exception as error:
        print(f"[mail] could not send notification to {recipient}: {error}")
        return False


def send_aliyun_sms(settings: dict, phone: str, code: str) -> bool:
    """Send a verification code through Aliyun Dysmsapi using HMAC-SHA1 signing."""
    phone = str(phone or "").strip()
    if not PHONE_RE.fullmatch(phone):
        return False
    access_key_id = str(settings.get("accessKeyId") or "").strip()
    access_key_secret = str(settings.get("accessKeySecret") or "").strip()
    sign_name = str(settings.get("signName") or "").strip()
    template_code = str(settings.get("templateCode") or "").strip()
    if not all((access_key_id, access_key_secret, sign_name, template_code)):
        return False
    try:
        import base64
        import json as json_module
        import urllib.parse
        import urllib.request
        from datetime import datetime, timezone

        def percent_encode(value: object) -> str:
            return urllib.parse.quote(str(value), safe="~")

        params = {
            "AccessKeyId": access_key_id,
            "Action": "SendSms",
            "Format": "JSON",
            "PhoneNumbers": phone,
            "RegionId": str(settings.get("regionId") or "cn-hangzhou"),
            "SignName": sign_name,
            "SignatureMethod": "HMAC-SHA1",
            "SignatureNonce": uuid.uuid4().hex,
            "SignatureVersion": "1.0",
            "TemplateCode": template_code,
            "TemplateParam": json_module.dumps({"code": code}, ensure_ascii=False, separators=(",", ":")),
            "Timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "Version": "2017-05-25",
        }
        canonical = "&".join(
            f"{percent_encode(key)}={percent_encode(value)}"
            for key, value in sorted(params.items())
        )
        string_to_sign = f"GET&%2F&{percent_encode(canonical)}"
        digest = hmac.new(
            f"{access_key_secret}&".encode("utf-8"),
            string_to_sign.encode("utf-8"),
            hashlib.sha1,
        ).digest()
        signature = base64.b64encode(digest).decode("ascii")
        url = "https://dysmsapi.aliyuncs.com/?" + canonical + "&Signature=" + percent_encode(signature)
        request = urllib.request.Request(url, headers={"Accept": "application/json"})
        with urllib.request.urlopen(request, timeout=10) as response:
            payload = json_module.loads(response.read() or b"{}")
        if payload.get("Code") == "OK":
            return True
        print(f"[sms] Aliyun rejected message for {phone}: {payload.get('Code')} {payload.get('Message')}")
        return False
    except Exception as error:
        print(f"[sms] could not send message to {phone}: {error}")
        return False


def load_or_create_secret(path: Path) -> bytes:
    if path.exists():
        try:
            secret = bytes.fromhex(path.read_text(encoding="ascii").strip())
            if len(secret) >= 32:
                return secret
        except (OSError, ValueError):
            pass
    secret = secrets.token_bytes(48)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(secret.hex() + "\n", encoding="ascii")
    try:
        path.chmod(0o600)
    except OSError:
        pass
    return secret


def b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def b64url_decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def create_session_token(secret: bytes, user_id: str) -> str:
    payload = {
        "uid": user_id,
        "iat": int(time.time()),
        "exp": int(time.time()) + SESSION_MAX_AGE,
    }
    encoded = b64url_encode(
        json.dumps(payload, separators=(",", ":")).encode("utf-8")
    )
    signature = hmac.new(secret, encoded.encode("ascii"), hashlib.sha256).digest()
    return f"{encoded}.{b64url_encode(signature)}"


def verify_session_token(secret: bytes, token: str) -> str | None:
    try:
        encoded, signature_encoded = token.split(".", 1)
        signature = b64url_decode(signature_encoded)
    except (ValueError, TypeError):
        return None
    expected = hmac.new(secret, encoded.encode("ascii"), hashlib.sha256).digest()
    if not hmac.compare_digest(signature, expected):
        return None
    try:
        payload = json.loads(b64url_decode(encoded).decode("utf-8"))
        expires = int(payload.get("exp", 0))
        user_id = str(payload.get("uid", ""))
    except (ValueError, TypeError, json.JSONDecodeError):
        return None
    if not user_id or expires < int(time.time()):
        return None
    return user_id


class AdminStore:
    """Independent administrator credential store; never mixed with user accounts."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.lock = threading.RLock()
        self.data = self._load()

    @property
    def configured(self) -> bool:
        return isinstance(self.data, dict) and bool(self.data.get("passwordHash"))

    @property
    def username(self) -> str:
        return str((self.data or {}).get("username") or "admin")

    @property
    def nickname(self) -> str:
        return str((self.data or {}).get("nickname") or self.username)

    @property
    def email(self) -> str:
        return str((self.data or {}).get("email") or "")

    def profile(self) -> dict:
        return {
            "username": self.username,
            "nickname": self.nickname,
            "email": self.email,
        }

    def _load(self) -> dict | None:
        if not self.path.exists():
            return None
        try:
            payload = load_json(self.path)
            if not isinstance(payload, dict):
                raise ValueError("Invalid admin file")
            if not isinstance(payload.get("username"), str) or not isinstance(payload.get("passwordHash"), str):
                raise ValueError("Invalid admin credentials")
            return payload
        except (OSError, ValueError, json.JSONDecodeError) as error:
            print(f"[admin] could not read admin credentials: {error}")
            return None

    def verify(self, username: object, password: object) -> bool:
        if not self.configured:
            return False
        if str(username or "").strip().casefold() != self.username.casefold():
            return False
        return verify_password(str(password or ""), self.data["passwordHash"])

    def change_password(self, current_password: object, new_password: object) -> None:
        if not self.verify(self.username, current_password):
            raise ApiError(400, "当前管理员密码不正确。")
        password_text = str(new_password or "")
        if len(password_text) < 10:
            raise ApiError(400, "管理员新密码至少需要 10 位。")
        if len(password_text) > 128:
            raise ApiError(400, "管理员密码不能超过 128 位。")
        record = dict(self.data or {})
        record.update({
            "version": 1,
            "username": self.username,
            "nickname": self.nickname,
            "email": self.email,
            "passwordHash": hash_password(password_text),
            "updatedAt": now_iso(),
        })
        with self.lock:
            try:
                write_json_atomic(self.path, record)
            except OSError as error:
                raise ApiError(500, "管理员密码保存失败，请检查磁盘权限。") from error
            self.data = record

    def update_profile(self, nickname: object, email: object) -> dict:
        nickname_text = clean_text(nickname, 24)
        email_text = clean_text(email, 120)
        if not nickname_text:
            raise ApiError(400, "管理员昵称不能为空。")
        record = dict(self.data or {})
        record.update({
            "version": 1,
            "username": self.username,
            "nickname": nickname_text,
            "email": email_text,
            "updatedAt": now_iso(),
        })
        with self.lock:
            try:
                write_json_atomic(self.path, record)
            except OSError as error:
                raise ApiError(500, "管理员资料保存失败，请检查磁盘权限。") from error
            self.data = record
        return self.profile()


class AnnouncementStore:
    """Website announcement shown on every entry, editable from /admin."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.lock = threading.RLock()
        self.data = self._load()

    def _load(self) -> dict:
        if not self.path.exists():
            return copy.deepcopy(DEFAULT_ANNOUNCEMENT)
        try:
            payload = load_json(self.path)
            if not isinstance(payload, dict):
                raise ValueError("Invalid announcement")
            text = str(payload.get("text") or "").strip()
            duration = int(payload.get("duration") or 5)
            enabled = bool(payload.get("enabled", True))
            if not text:
                text = DEFAULT_ANNOUNCEMENT_TEXT
            return {"enabled": enabled, "text": text[:600], "duration": max(3, min(30, duration))}
        except (OSError, ValueError, TypeError, json.JSONDecodeError) as error:
            print(f"[admin] could not read announcement settings: {error}")
            return copy.deepcopy(DEFAULT_ANNOUNCEMENT)

    def snapshot(self) -> dict:
        with self.lock:
            return copy.deepcopy(self.data)

    def update(self, enabled: object, text: object, duration: object) -> dict:
        cleaned = str(text or "").strip()
        if not cleaned:
            raise ApiError(400, "公告内容不能为空。")
        if len(cleaned) > 600:
            raise ApiError(400, "公告内容不能超过 600 字。")
        try:
            seconds = int(duration)
        except (TypeError, ValueError) as error:
            raise ApiError(400, "公告显示时长必须是整数秒。") from error
        if seconds < 3 or seconds > 30:
            raise ApiError(400, "公告显示时长需要在 3–30 秒之间。")
        data = {"enabled": bool(enabled), "text": cleaned, "duration": seconds}
        with self.lock:
            try:
                write_json_atomic(self.path, {"version": 1, **data})
            except OSError as error:
                raise ApiError(500, "公告保存失败，请检查磁盘权限。") from error
            self.data = data
            return copy.deepcopy(data)


class MailSettingsStore:
    """SMTP settings editable from the admin console; env vars remain a fallback."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.lock = threading.RLock()
        self.data = self._load()

    def _load(self) -> dict:
        fallback = mail_settings_from_env()
        if not self.path.exists():
            return fallback
        try:
            payload = load_json(self.path)
            if not isinstance(payload, dict):
                raise ValueError("Invalid mail settings")
            return {
                "host": str(payload.get("host") or "").strip(),
                "port": int(payload.get("port") or 587),
                "username": str(payload.get("username") or "").strip(),
                "password": str(payload.get("password") or ""),
                "sender": str(payload.get("sender") or "").strip(),
                "ssl": bool(payload.get("ssl")),
            }
        except (OSError, ValueError, TypeError, json.JSONDecodeError) as error:
            print(f"[mail] could not read mail settings: {error}")
            return fallback

    @property
    def configured(self) -> bool:
        return bool(
            self.data.get("host")
            and self.data.get("sender")
            and (not self.data.get("username") or self.data.get("password"))
        )

    def config(self) -> dict:
        with self.lock:
            return copy.deepcopy(self.data)

    def snapshot(self) -> dict:
        with self.lock:
            return {
                "host": self.data.get("host", ""),
                "port": int(self.data.get("port") or 587),
                "username": self.data.get("username", ""),
                "sender": self.data.get("sender", ""),
                "ssl": bool(self.data.get("ssl")),
                "hasPassword": bool(self.data.get("password")),
                "configured": bool(
                    self.data.get("host")
                    and self.data.get("sender")
                    and (not self.data.get("username") or self.data.get("password"))
                ),
            }

    def update(self, host: object, port: object, username: object, password: object, sender: object, ssl: object) -> dict:
        host_text = clean_text(host, 160)
        sender_text = clean_text(sender, 200)
        try:
            port_number = int(port)
        except (TypeError, ValueError) as error:
            raise ApiError(400, "SMTP 端口必须是整数。") from error
        if port_number < 1 or port_number > 65535:
            raise ApiError(400, "SMTP 端口需要在 1–65535 之间。")
        if host_text and not sender_text:
            raise ApiError(400, "配置 SMTP 时必须填写发件人地址。")
        next_data = {
            "host": host_text,
            "port": port_number,
            "username": clean_text(username, 160),
            "password": str(password or "") if password is not None and str(password) != "" else self.data.get("password", ""),
            "sender": sender_text,
            "ssl": bool(ssl),
        }
        with self.lock:
            try:
                write_json_atomic(self.path, {"version": 1, **next_data})
                os.chmod(self.path, 0o600)
            except OSError as error:
                raise ApiError(500, "邮件设置保存失败，请检查磁盘权限。") from error
            self.data = next_data
            return self.snapshot()

    def send(self, recipient: str, subject: str, body: str) -> bool:
        return send_email_notification(recipient, subject, body, self.config())


class SmsSettingsStore:
    """Aliyun SMS settings editable from the admin console."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.lock = threading.RLock()
        self.data = self._load()

    def _empty(self) -> dict:
        return {
            "accessKeyId": "",
            "accessKeySecret": "",
            "signName": "",
            "templateCode": "",
            "regionId": "cn-hangzhou",
        }

    def _load(self) -> dict:
        if not self.path.exists():
            return self._empty()
        try:
            payload = load_json(self.path)
            if not isinstance(payload, dict):
                raise ValueError("Invalid SMS settings")
            data = self._empty()
            for key in ("accessKeyId", "accessKeySecret", "signName", "templateCode", "regionId"):
                data[key] = str(payload.get(key) or "").strip()
            data["regionId"] = data["regionId"] or "cn-hangzhou"
            return data
        except (OSError, ValueError, TypeError, json.JSONDecodeError) as error:
            print(f"[sms] could not read SMS settings: {error}")
            return self._empty()

    @property
    def configured(self) -> bool:
        return bool(
            self.data.get("accessKeyId")
            and self.data.get("accessKeySecret")
            and self.data.get("signName")
            and self.data.get("templateCode")
        )

    def snapshot(self) -> dict:
        with self.lock:
            return {
                "accessKeyId": self.data.get("accessKeyId", ""),
                "signName": self.data.get("signName", ""),
                "templateCode": self.data.get("templateCode", ""),
                "regionId": self.data.get("regionId", "cn-hangzhou"),
                "hasSecret": bool(self.data.get("accessKeySecret")),
                "configured": bool(
                    self.data.get("accessKeyId")
                    and self.data.get("accessKeySecret")
                    and self.data.get("signName")
                    and self.data.get("templateCode")
                ),
            }

    def update(
        self,
        access_key_id: object,
        access_key_secret: object,
        sign_name: object,
        template_code: object,
        region_id: object,
    ) -> dict:
        next_data = {
            "accessKeyId": str(access_key_id or "").strip(),
            "accessKeySecret": str(access_key_secret or "") if access_key_secret not in (None, "") else self.data.get("accessKeySecret", ""),
            "signName": str(sign_name or "").strip(),
            "templateCode": str(template_code or "").strip(),
            "regionId": str(region_id or "cn-hangzhou").strip() or "cn-hangzhou",
        }
        values = [next_data["accessKeyId"], next_data["accessKeySecret"], next_data["signName"], next_data["templateCode"]]
        if any(values) and not all(values):
            raise ApiError(400, "短信配置需要同时填写 AccessKey ID、Secret、签名和模板编号。")
        with self.lock:
            try:
                write_json_atomic(self.path, {"version": 1, **next_data})
                os.chmod(self.path, 0o600)
            except OSError as error:
                raise ApiError(500, "短信设置保存失败，请检查磁盘权限。") from error
            self.data = next_data
            return self.snapshot()

    def send(self, phone: str, code: str) -> bool:
        with self.lock:
            settings = copy.deepcopy(self.data)
        return send_aliyun_sms(settings, phone, code)


class FeedbackStore:
    """Small JSON-backed inbox for human support feedback."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.lock = threading.RLock()
        self.items = self._load()

    def _load(self) -> list[dict]:
        if not self.path.exists():
            return []
        try:
            payload = load_json(self.path)
            items = payload.get("items") if isinstance(payload, dict) else payload
            return [item for item in items if isinstance(item, dict)][:1000] if isinstance(items, list) else []
        except (OSError, ValueError, json.JSONDecodeError) as error:
            print(f"[feedback] could not read feedback: {error}")
            return []

    def _save(self) -> None:
        with self.lock:
            try:
                write_json_atomic(self.path, {"version": 1, "items": self.items})
            except OSError as error:
                raise ApiError(500, "反馈保存失败，请检查磁盘权限。") from error

    def add(self, user_id: str, category: object, text: object, contact: object) -> dict:
        body = clean_text(text, 2000)
        if not body:
            raise ApiError(400, "反馈内容不能为空。")
        item = {
            "id": f"feedback-{uuid.uuid4().hex}",
            "userId": user_id,
            "category": clean_text(category, 40) or "其他",
            "text": body,
            "contact": clean_text(contact, 120),
            "status": "open",
            "createdAt": now_iso(),
        }
        with self.lock:
            self.items = [item, *self.items][:1000]
            self._save()
            return copy.deepcopy(item)

    def list(self, limit: int = 200) -> list[dict]:
        with self.lock:
            return [copy.deepcopy(item) for item in self.items[:limit]]


class PeopleStore:
    """Small JSON-backed list of circle people managed in the admin console."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.lock = threading.RLock()
        self.people = self._load()

    def _normalize(self, item: object) -> dict | None:
        if not isinstance(item, dict):
            return None
        item_id = str(item.get("id") or "").strip()
        name = clean_text(item.get("name"), 50)
        if not item_id or not name:
            return None
        raw_tags = item.get("tags")
        if isinstance(raw_tags, str):
            raw_tags = re.split(r"[,，、\n]+", raw_tags)
        tags = []
        if isinstance(raw_tags, list):
            for raw_tag in raw_tags[:8]:
                tag = clean_text(raw_tag, 20)
                if tag and tag not in tags:
                    tags.append(tag)
        return {
            "id": item_id,
            "name": name,
            "title": clean_text(item.get("title"), 60) or "胶圈人物",
            "bio": clean_text(item.get("bio"), 500),
            "tags": tags,
            "link": clean_text(item.get("link"), 500),
            "links": normalize_person_links(item.get("links")),
            "detail": clean_text(item.get("detail"), MAX_PEOPLE_DETAIL),
            "avatar": str(item.get("avatar") or "").strip(),
            "order": int(item.get("order") or 0),
        }

    def _load(self) -> list[dict]:
        if not self.path.exists():
            return copy.deepcopy(DEFAULT_PEOPLE)
        try:
            payload = load_json(self.path)
            items = payload.get("people") if isinstance(payload, dict) else payload
            if not isinstance(items, list):
                raise ValueError("Invalid people data")
            people = []
            for item in items:
                normalized = self._normalize(item)
                if normalized:
                    people.append(normalized)
            return people or copy.deepcopy(DEFAULT_PEOPLE)
        except (OSError, ValueError, TypeError, json.JSONDecodeError) as error:
            print(f"[people] could not read people data: {error}")
            return copy.deepcopy(DEFAULT_PEOPLE)

    def _save(self) -> None:
        try:
            write_json_atomic(self.path, {"version": 1, "people": self.people[:MAX_PEOPLE]})
        except OSError as error:
            raise ApiError(500, "胶圈人物保存失败，请检查磁盘权限。") from error

    def list(self) -> list[dict]:
        with self.lock:
            people = copy.deepcopy(self.people[:MAX_PEOPLE])
            people.sort(key=lambda item: (int(item.get("order") or 0), item.get("name") or ""))
            return people

    def update(self, person_id: str, payload: object) -> dict:
        if not isinstance(payload, dict):
            raise ApiError(400, "胶圈人物数据格式不正确。")
        name = clean_text(payload.get("name"), 50)
        if not name:
            raise ApiError(400, "人物名称不能为空。")
        title = clean_text(payload.get("title"), 60) or "胶圈人物"
        bio = clean_text(payload.get("bio"), 500)
        raw_tags = payload.get("tags")
        if isinstance(raw_tags, str):
            raw_tags = re.split(r"[,，、\n]+", raw_tags)
        tags = []
        if isinstance(raw_tags, list):
            for raw_tag in raw_tags[:8]:
                tag = clean_text(raw_tag, 20)
                if tag and tag not in tags:
                    tags.append(tag)
        link = clean_text(payload.get("link"), 500)
        if link and not re.fullmatch(r"https?://[^\s]+", link, re.IGNORECASE):
            raise ApiError(400, "人物主页链接格式不正确。")
        extra_links = None
        if "links" in payload:
            extra_links = normalize_person_links(payload.get("links"))
        detail = clean_text(payload.get("detail"), MAX_PEOPLE_DETAIL)
        avatar = str(payload.get("avatar") or "").strip()
        if avatar:
            if len(avatar) > MAX_AVATAR_CHARS:
                raise ApiError(400, "头像图片过大，请压缩后再上传。")
            if not (AVATAR_RE.fullmatch(avatar) or re.fullmatch(r"/assets/[A-Za-z0-9._-]+\.(?:png|jpe?g|webp)", avatar, re.IGNORECASE)):
                raise ApiError(400, "头像格式不正确。")
        with self.lock:
            for person in self.people:
                if person.get("id") != person_id:
                    continue
                if extra_links is not None:
                    person["links"] = extra_links
                person.update({
                    "name": name,
                    "title": title,
                    "bio": bio,
                    "tags": tags,
                    "link": link,
                    "detail": detail,
                    "avatar": avatar,
                })
                self._save()
                return copy.deepcopy(person)
        raise ApiError(404, "胶圈人物不存在。")


class UserStore:
    """Small JSON-backed account store with salted password hashes."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.lock = threading.RLock()
        self.users = self._load()
        self._ensure_account_fields()

    def _new_friend_code(self, used: set[str] | None = None) -> str:
        used = used if used is not None else {user.get("friendCode", "").casefold() for user in self.users}
        for _ in range(80):
            code = "G" + "".join(secrets.choice(FRIEND_CODE_ALPHABET) for _ in range(7))
            if code.casefold() not in used:
                return code
        return "G" + uuid.uuid4().hex[:7].upper()

    def _ensure_account_fields(self) -> None:
        """Give legacy accounts a unique friend code before the first request."""
        changed = False
        used = set()
        with self.lock:
            for user in self.users:
                code = str(user.get("friendCode") or "").strip()
                if not FRIEND_CODE_RE.fullmatch(code) or code.casefold() in used:
                    code = self._new_friend_code(used)
                    user["friendCode"] = code
                    changed = True
                used.add(code.casefold())
                if not isinstance(user.get("email"), str):
                    user["email"] = ""
                    changed = True
            if changed:
                try:
                    write_json_atomic(self.path, {"version": 1, "users": self.users})
                    print("[auth] assigned unique friend codes to existing accounts")
                except OSError as error:
                    print(f"[auth] could not persist friend codes: {error}")

    def _load(self) -> list[dict]:
        if not self.path.exists():
            return []
        try:
            payload = load_json(self.path)
            users = payload.get("users") if isinstance(payload, dict) else None
            if not isinstance(users, list):
                raise ValueError("Invalid users file")
            return [user for user in users if self._valid_stored_user(user)]
        except (OSError, ValueError, json.JSONDecodeError) as error:
            backup = self.path.with_name(f"users.broken-{int(datetime.now().timestamp())}.json")
            try:
                os.replace(self.path, backup)
                print(f"[auth] could not read users ({error}); moved to {backup.name}")
            except OSError:
                print(f"[auth] could not read users ({error}); starting with no accounts")
            return []

    @staticmethod
    def _valid_stored_user(user: object) -> bool:
        return (
            isinstance(user, dict)
            and isinstance(user.get("id"), str)
            and isinstance(user.get("username"), str)
            and isinstance(user.get("usernameKey"), str)
            and isinstance(user.get("passwordHash"), str)
        )

    @staticmethod
    def public_user(user: dict) -> dict:
        return {
            "id": user["id"],
            "username": user["username"],
            "avatar": user.get("avatar", ""),
            "friendCode": user.get("friendCode", ""),
            "email": user.get("email", ""),
            "emailVerifiedAt": user.get("emailVerifiedAt", ""),
            "phone": user.get("phone", ""),
            "phoneVerifiedAt": user.get("phoneVerifiedAt", ""),
            "showCircleToFriends": bool(user.get("showCircleToFriends", True)),
            "createdAt": user.get("createdAt", ""),
        }

    def count(self) -> int:
        with self.lock:
            return len(self.users)

    def admin_list(self) -> list[dict]:
        with self.lock:
            return [
                {
                    "id": user["id"],
                    "username": user["username"],
                    "friendCode": user.get("friendCode", ""),
                    "email": user.get("email", ""),
                    "emailVerifiedAt": user.get("emailVerifiedAt", ""),
                    "phone": user.get("phone", ""),
                    "phoneVerifiedAt": user.get("phoneVerifiedAt", ""),
                    "avatar": user.get("avatar", ""),
                    "createdAt": user.get("createdAt", ""),
                    "lastLoginAt": user.get("lastLoginAt", ""),
                    "disabled": bool(user.get("disabled")),
                    "disabledAt": user.get("disabledAt", ""),
                    "disabledReason": user.get("disabledReason", ""),
                }
                for user in self.users
            ]

    def set_disabled(self, user_id: str, disabled: bool, reason: object = "") -> dict:
        with self.lock:
            record = None
            for user in self.users:
                if user["id"] == user_id:
                    record = user
                    break
            if not record:
                raise ApiError(404, "账户不存在。")
            if disabled:
                record["disabled"] = True
                record["disabledAt"] = now_iso()
                record["disabledReason"] = clean_text(reason, 120)
            else:
                record.pop("disabled", None)
                record.pop("disabledAt", None)
                record.pop("disabledReason", None)
            record["updatedAt"] = now_iso()
            try:
                write_json_atomic(self.path, {"version": 1, "users": self.users})
            except OSError as error:
                raise ApiError(500, "账户状态保存失败，请检查磁盘权限。") from error
            return {
                "id": record["id"],
                "username": record["username"],
                "disabled": bool(record.get("disabled")),
                "disabledAt": record.get("disabledAt", ""),
                "disabledReason": record.get("disabledReason", ""),
            }

    def get(self, user_id: str) -> dict | None:
        with self.lock:
            for user in self.users:
                if user["id"] == user_id:
                    return self.public_user(user)
            return None

    def find_record(self, username: str) -> dict | None:
        key = username.strip().casefold()
        with self.lock:
            for user in self.users:
                if user["usernameKey"] == key:
                    return copy.deepcopy(user)
            return None

    def find_by_friend_code(self, code: str) -> dict | None:
        key = str(code or "").strip().casefold()
        if not key:
            return None
        with self.lock:
            for user in self.users:
                if str(user.get("friendCode") or "").casefold() == key:
                    return self.public_user(user)
            return None

    def find_record_by_id(self, user_id: str) -> dict | None:
        with self.lock:
            for user in self.users:
                if user["id"] == user_id:
                    return copy.deepcopy(user)
            return None

    def public_profile(self, user_id: str) -> dict | None:
        user = self.get(user_id)
        if not user:
            return None
        user = dict(user)
        user.pop("email", None)
        return user

    def list_ids(self) -> list[str]:
        with self.lock:
            return [
                str(user.get("id"))
                for user in self.users
                if user.get("id") and not user.get("disabled")
            ]

    def update_account(self, user_id: str, friend_code: object) -> dict:
        code = clean_text(friend_code, 20)
        if code and not FRIEND_CODE_RE.fullmatch(code):
            raise ApiError(400, "唯一ID只能使用大小写字母和数字，长度 4–20 位。")

        with self.lock:
            record = None
            for user in self.users:
                if user["id"] == user_id:
                    record = user
                    break
            if not record:
                raise ApiError(401, "账户不存在，请重新登录。")
            if code:
                key = code.casefold()
                for user in self.users:
                    if user["id"] != user_id and str(user.get("friendCode") or "").casefold() == key:
                        raise ApiError(409, "这个唯一ID已经被其他用户使用。")
                record["friendCode"] = code
            record["updatedAt"] = now_iso()
            try:
                write_json_atomic(self.path, {"version": 1, "users": self.users})
            except OSError as error:
                raise ApiError(500, "个人信息保存失败，请检查服务器磁盘空间。") from error
            return self.public_user(record)

    def email_in_use(self, email: object, exclude_user_id: str = "") -> bool:
        key = str(email or "").strip().casefold()
        if not key:
            return False
        with self.lock:
            return any(
                user["id"] != exclude_user_id and str(user.get("email") or "").strip().casefold() == key
                for user in self.users
            )

    def set_verified_email(self, user_id: str, email: object) -> dict:
        email_text = clean_text(email, 120)
        if not EMAIL_RE.fullmatch(email_text):
            raise ApiError(400, "请输入有效的邮箱地址。")
        with self.lock:
            for user in self.users:
                if user["id"] != user_id:
                    continue
                user["email"] = email_text
                user["emailVerifiedAt"] = now_iso()
                user["updatedAt"] = now_iso()
                try:
                    write_json_atomic(self.path, {"version": 1, "users": self.users})
                except OSError as error:
                    raise ApiError(500, "邮箱保存失败，请检查服务器磁盘空间。") from error
                return self.public_user(user)
        raise ApiError(401, "账户不存在，请重新登录。")

    def set_verified_phone(self, user_id: str, phone: object) -> dict:
        phone_text = str(phone or "").strip()
        if not PHONE_RE.fullmatch(phone_text):
            raise ApiError(400, "请输入有效的中国大陆手机号。")
        with self.lock:
            for user in self.users:
                if user["id"] != user_id:
                    continue
                user["phone"] = phone_text
                user["phoneVerifiedAt"] = now_iso()
                user["updatedAt"] = now_iso()
                try:
                    write_json_atomic(self.path, {"version": 1, "users": self.users})
                except OSError as error:
                    raise ApiError(500, "手机号保存失败，请检查服务器磁盘空间。") from error
                return self.public_user(user)
        raise ApiError(401, "账户不存在，请重新登录。")

    def phone_in_use(self, phone: object, exclude_user_id: str = "") -> bool:
        key = str(phone or "").strip()
        if not key:
            return False
        with self.lock:
            return any(
                user["id"] != exclude_user_id and str(user.get("phone") or "").strip() == key
                for user in self.users
            )

    def privacy(self, user_id: str) -> dict:
        with self.lock:
            for user in self.users:
                if user["id"] == user_id:
                    return {
                        "showCircleToFriends": bool(user.get("showCircleToFriends", True)),
                        "showModelsToFriends": bool(user.get("showModelsToFriends", True)),
                    }
        return {"showCircleToFriends": True, "showModelsToFriends": True}

    def set_privacy(self, user_id: str, show_circle: object, show_models: object = None) -> dict:
        with self.lock:
            for user in self.users:
                if user["id"] != user_id:
                    continue
                user["showCircleToFriends"] = bool(show_circle)
                if show_models is not None:
                    user["showModelsToFriends"] = bool(show_models)
                user["updatedAt"] = now_iso()
                try:
                    write_json_atomic(self.path, {"version": 1, "users": self.users})
                except OSError as error:
                    raise ApiError(500, "隐私设置保存失败，请检查磁盘权限。") from error
                return self.privacy(user_id)
        raise ApiError(401, "账户不存在，请重新登录。")

    def circle_visible(self, user_id: str) -> bool:
        with self.lock:
            for user in self.users:
                if user["id"] == user_id:
                    return bool(user.get("showCircleToFriends", True))
        return False

    def models_visible(self, user_id: str) -> bool:
        with self.lock:
            for user in self.users:
                if user["id"] == user_id:
                    return bool(user.get("showModelsToFriends", True))
        return False

    def reset_password(self, user_id: str, new_password: object) -> dict:
        password_text = str(new_password or "")
        if len(password_text) < 8:
            raise ApiError(400, "新密码至少需要 8 位。")
        if len(password_text) > 128:
            raise ApiError(400, "密码不能超过 128 位。")
        with self.lock:
            for user in self.users:
                if user["id"] != user_id:
                    continue
                user["passwordHash"] = hash_password(password_text)
                user["updatedAt"] = now_iso()
                user["lastPasswordChangedAt"] = now_iso()
                try:
                    write_json_atomic(self.path, {"version": 1, "users": self.users})
                except OSError as error:
                    raise ApiError(500, "密码保存失败，请检查服务器磁盘空间。") from error
                return self.public_user(user)
        raise ApiError(401, "账户不存在。")

    def create(self, username: object, password: object, friend_code: object = None) -> dict:
        cleaned_username = clean_text(username, 24)
        if not USERNAME_RE.fullmatch(cleaned_username):
            raise ApiError(400, "用户名需为 2–24 位中文、字母、数字、下划线或连字符。")
        password_text = str(password or "")
        if len(password_text) < 8:
            raise ApiError(400, "密码至少需要 8 位。")
        if len(password_text) > 128:
            raise ApiError(400, "密码不能超过 128 位。")

        requested_code = clean_text(friend_code, 20)
        if requested_code and not FRIEND_CODE_RE.fullmatch(requested_code):
            raise ApiError(400, "唯一ID只能使用大小写字母和数字，长度 4–20 位。")

        key = cleaned_username.casefold()
        with self.lock:
            if any(user["usernameKey"] == key for user in self.users):
                raise ApiError(409, "该用户名已经被注册。")
            if requested_code and any(
                str(user.get("friendCode") or "").casefold() == requested_code.casefold()
                for user in self.users
            ):
                raise ApiError(409, "这个唯一ID已经被其他用户使用。")
            record = {
                "id": uuid.uuid4().hex,
                "username": cleaned_username,
                "usernameKey": key,
                "friendCode": requested_code or self._new_friend_code(),
                "email": "",
                "passwordHash": hash_password(password_text),
                "createdAt": now_iso(),
                "lastLoginAt": now_iso(),
            }
            users = [*self.users, record]
            try:
                write_json_atomic(self.path, {"version": 1, "users": users})
            except OSError as error:
                raise ApiError(500, "账户数据写入失败，请检查磁盘空间或权限。") from error
            self.users = users
        return self.public_user(record)

    def authenticate(self, username: object, password: object) -> dict | None:
        record = self.find_record(str(username or ""))
        if not record or record.get("disabled"):
            return None
        if not verify_password(str(password or ""), record["passwordHash"]):
            return None
        with self.lock:
            for user in self.users:
                if user["id"] == record["id"]:
                    user["lastLoginAt"] = now_iso()
                    break
            try:
                write_json_atomic(self.path, {"version": 1, "users": self.users})
            except OSError:
                pass
        return self.public_user(record)

    def update_avatar(self, user_id: str, avatar: object) -> dict:
        text = str(avatar or "").strip()
        if text:
            if len(text) > MAX_AVATAR_CHARS:
                raise ApiError(413, "头像图片过大，请选择更小的图片。")
            if not AVATAR_RE.fullmatch(text):
                raise ApiError(400, "头像格式不正确，请使用 JPG、PNG 或 WebP。")
        with self.lock:
            for user in self.users:
                if user["id"] != user_id:
                    continue
                if text:
                    user["avatar"] = text
                else:
                    user.pop("avatar", None)
                user["updatedAt"] = now_iso()
                try:
                    write_json_atomic(self.path, {"version": 1, "users": self.users})
                except OSError as error:
                    raise ApiError(500, "头像保存失败，请检查服务器磁盘空间。") from error
                return self.public_user(user)
        raise ApiError(401, "账户不存在，请重新登录。")

    def change_password(self, user_id: str, current_password: object, new_password: object) -> dict:
        record = None
        with self.lock:
            for user in self.users:
                if user["id"] == user_id:
                    record = copy.deepcopy(user)
                    break
        if not record:
            raise ApiError(401, "账户不存在，请重新登录。")
        if not verify_password(str(current_password or ""), record["passwordHash"]):
            raise ApiError(400, "当前密码不正确。")

        password_text = str(new_password or "")
        if len(password_text) < 8:
            raise ApiError(400, "新密码至少需要 8 位。")
        if len(password_text) > 128:
            raise ApiError(400, "新密码不能超过 128 位。")
        if verify_password(password_text, record["passwordHash"]):
            raise ApiError(400, "新密码不能与当前密码相同。")

        with self.lock:
            for user in self.users:
                if user["id"] != user_id:
                    continue
                user["passwordHash"] = hash_password(password_text)
                user["updatedAt"] = now_iso()
                user["lastPasswordChangedAt"] = now_iso()
                try:
                    write_json_atomic(self.path, {"version": 1, "users": self.users})
                except OSError as error:
                    raise ApiError(500, "密码保存失败，请检查服务器磁盘空间。") from error
                return self.public_user(user)
        raise ApiError(401, "账户不存在，请重新登录。")


class ArchiveStore:
    """Thread-safe JSON archive for one account."""

    def __init__(self, archive_path: Path, initial_archive: object | None = None) -> None:
        self.archive_path = Path(archive_path)
        self.trash_path = self.archive_path.with_name("trash.json")
        self.lock = threading.RLock()
        self.archive_path.parent.mkdir(parents=True, exist_ok=True)
        self.archive = self._load_or_initialize(initial_archive)

    def _empty_archive(self) -> dict:
        return {
            "version": 1,
            "revision": 1,
            "updatedAt": now_iso(),
            "kits": [],
        }

    def _normalize_archive(self, raw: object) -> dict:
        if not isinstance(raw, dict):
            raise ValueError("Archive root must be an object")
        raw_kits = raw.get("kits")
        if not isinstance(raw_kits, list):
            raise ValueError("Archive kits must be a list")

        kits: list[dict] = []
        seen_ids: set[str] = set()
        for item in raw_kits:
            if not isinstance(item, dict):
                continue
            try:
                kit = normalize_kit(item)
            except ApiError:
                continue
            if kit["id"] in seen_ids:
                kit["id"] = f"kit-{uuid.uuid4().hex}"
            seen_ids.add(kit["id"])
            kits.append(kit)

        raw_revision = raw.get("revision", 1)
        try:
            revision = max(1, int(raw_revision))
        except (TypeError, ValueError):
            revision = 1

        return {
            "version": 1,
            "revision": revision,
            "updatedAt": normalize_timestamp(raw.get("updatedAt"), now_iso()),
            "kits": kits,
        }

    def _load_or_initialize(self, initial_archive: object | None) -> dict:
        if self.archive_path.exists():
            try:
                archive = self._normalize_archive(load_json(self.archive_path))
                print(f"[archive] loaded {len(archive['kits'])} records for {self.archive_path.parent.name}")
                return archive
            except (OSError, ValueError, json.JSONDecodeError) as error:
                backup = self.archive_path.with_name(
                    f"archive.broken-{int(datetime.now().timestamp())}.json"
                )
                try:
                    os.replace(self.archive_path, backup)
                    print(f"[archive] could not read archive ({error}); moved to {backup.name}")
                except OSError:
                    print(f"[archive] could not read archive ({error}); starting empty")

        archive = (
            self._normalize_archive(initial_archive)
            if initial_archive is not None
            else self._empty_archive()
        )
        self._persist(archive)
        print(f"[archive] initialized {self.archive_path.parent.name} with {len(archive['kits'])} records")
        return archive

    def _persist(self, archive: dict) -> None:
        write_json_atomic(self.archive_path, archive)

    def _assert_expected_revision(self, expected_revision: int | None) -> None:
        if expected_revision is None:
            return
        current = int(self.archive.get("revision", 0))
        if expected_revision != current:
            raise ApiError(409, "数据已在其他设备更新，请刷新最新版本后重试。")

    def _load_trash(self) -> dict:
        if not self.trash_path.exists():
            return {"version": 1, "items": []}
        try:
            raw = load_json(self.trash_path)
        except (OSError, ValueError, json.JSONDecodeError):
            return {"version": 1, "items": []}
        raw_items = raw.get("items") if isinstance(raw, dict) else None
        if not isinstance(raw_items, list):
            return {"version": 1, "items": []}
        now = time.time()
        items = []
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            kit = item.get("kit")
            if not isinstance(kit, dict) or not str(kit.get("id") or "").strip():
                continue
            try:
                deleted_epoch = float(item.get("deletedAtEpoch") or 0)
            except (TypeError, ValueError):
                deleted_epoch = 0
            if deleted_epoch and now - deleted_epoch > TRASH_TTL_SECONDS:
                continue
            trash_id = str(item.get("trashId") or "").strip()
            if not trash_id:
                continue
            items.append({
                "trashId": trash_id,
                "deletedAt": str(item.get("deletedAt") or now_iso()),
                "deletedAtEpoch": deleted_epoch,
                "originalIndex": max(0, int(item.get("originalIndex") or 0)),
                "kit": copy.deepcopy(kit),
            })
        items = items[:MAX_TRASH_ITEMS]
        return {"version": 1, "items": items}

    def _persist_trash(self, trash: dict) -> None:
        try:
            write_json_atomic(self.trash_path, trash)
        except OSError as error:
            raise ApiError(500, "回收站保存失败，请检查磁盘空间或权限。") from error

    def trash_list(self) -> list[dict]:
        with self.lock:
            trash = self._load_trash()
            result = []
            for item in trash["items"]:
                kit = item["kit"]
                photos = kit.get("photos") if isinstance(kit.get("photos"), list) else []
                result.append({
                    "trashId": item["trashId"],
                    "deletedAt": item["deletedAt"],
                    "id": kit.get("id", ""),
                    "name": kit.get("name", ""),
                    "grade": kit.get("grade", "OTHER"),
                    "scale": kit.get("scale", ""),
                    "series": kit.get("series", ""),
                    "status": kit.get("status", "backlog"),
                    "photoCount": len(photos),
                })
            return result

    def restore_trash(self, trash_id: str, expected_revision: int | None = None) -> dict:
        with self.lock:
            self._assert_expected_revision(expected_revision)
            trash = self._load_trash()
            index = next((i for i, item in enumerate(trash["items"]) if item["trashId"] == trash_id), None)
            if index is None:
                raise ApiError(404, "回收站中找不到这条档案，可能已恢复或已清除。")
            item = trash["items"].pop(index)
            kit = copy.deepcopy(item["kit"])
            kit_id = str(kit.get("id") or "")
            if any(existing.get("id") == kit_id for existing in self.archive["kits"]):
                trash["items"].insert(index, item)
                raise ApiError(409, "相同的机体档案已经存在。")
            kits = list(self.archive["kits"])
            kits.insert(min(max(0, int(item.get("originalIndex") or 0)), len(kits)), kit)
            self._persist_trash(trash)
            try:
                return self._commit(kits)
            except ApiError:
                trash["items"].insert(index, item)
                try:
                    self._persist_trash(trash)
                except ApiError:
                    pass
                raise

    def purge_trash(self, trash_id: str) -> None:
        with self.lock:
            trash = self._load_trash()
            index = next((i for i, item in enumerate(trash["items"]) if item["trashId"] == trash_id), None)
            if index is None:
                raise ApiError(404, "回收站中找不到这条档案。")
            trash["items"].pop(index)
            self._persist_trash(trash)

    def clear_trash(self) -> None:
        with self.lock:
            self._persist_trash({"version": 1, "items": []})

    def _commit(self, kits: list[dict]) -> dict:
        revision = int(self.archive.get("revision", 0)) + 1
        next_archive = {
            "version": 1,
            "revision": revision,
            "updatedAt": now_iso(),
            "kits": kits,
        }
        try:
            self._persist(next_archive)
        except OSError as error:
            raise ApiError(500, "档案写入失败，请检查磁盘空间或权限。") from error
        self.archive = next_archive
        return copy.deepcopy(next_archive)

    def snapshot(self) -> dict:
        with self.lock:
            return copy.deepcopy(self.archive)

    def revision(self) -> dict:
        with self.lock:
            return {
                "revision": int(self.archive.get("revision", 0)),
                "updatedAt": self.archive.get("updatedAt", ""),
            }

    def kit_count(self, approved_only: bool = True) -> int:
        with self.lock:
            kits = self.archive.get("kits", [])
            if not approved_only:
                return len(kits)
            return sum(1 for kit in kits if review_status(kit) == "approved")

    def kit_summaries(self, limit: int = 16, offset: int = 0, approved_only: bool = True) -> tuple[int, list[dict]]:
        with self.lock:
            kits = self.archive.get("kits", [])
            if approved_only:
                kits = [kit for kit in kits if review_status(kit) == "approved"]
            total = len(kits)
            page = kits[offset:offset + max(1, min(limit, 60))]
            summaries = []
            for kit in page:
                photos = kit.get("photos") if isinstance(kit.get("photos"), list) else []
                summaries.append({
                    "id": kit.get("id", ""),
                    "name": kit.get("name", ""),
                    "grade": kit.get("grade", "OTHER"),
                    "scale": kit.get("scale", ""),
                    "series": kit.get("series", ""),
                    "status": kit.get("status", "backlog"),
                    "rating": kit.get("rating", 0),
                    "image": kit.get("image", ""),
                    "buildDate": kit.get("buildDate", ""),
                    "createdAt": kit.get("createdAt", ""),
                    "photoCount": len(photos),
                })
            return total, summaries

    def find_kit(self, kit_id: str, approved_only: bool = False) -> dict | None:
        with self.lock:
            for kit in self.archive.get("kits", []):
                if kit.get("id") == kit_id:
                    if approved_only and review_status(kit) != "approved":
                        return None
                    return copy.deepcopy(kit)
            return None

    def _apply_auto_review(self, kit: dict) -> dict:
        review = moderation.review_kit(kit, self.archive_path.parent / "moderation-cache")
        kit["reviewStatus"] = review["status"]
        kit["reviewSource"] = "auto"
        kit["reviewReason"] = review["reason"]
        kit["submittedAt"] = now_iso()
        kit["reviewedAt"] = now_iso()
        return kit

    def review_kit(self, kit_id: str, status: str) -> dict:
        if status not in {"approved", "rejected"}:
            raise ApiError(400, "审核结果不正确。")
        with self.lock:
            for index, existing in enumerate(self.archive.get("kits", [])):
                if existing.get("id") != kit_id:
                    continue
                kit = copy.deepcopy(existing)
                kit["reviewStatus"] = status
                kit["reviewSource"] = "manual"
                kit["reviewReason"] = "管理员通过" if status == "approved" else "管理员驳回"
                kit["reviewedAt"] = now_iso()
                kit["submittedAt"] = existing.get("submittedAt") or existing.get("createdAt") or now_iso()
                kits = list(self.archive["kits"])
                kits[index] = kit
                return self._commit(kits)
            raise ApiError(404, "待审核的模型档案不存在。")

    def create(self, raw: object, expected_revision: int | None = None) -> dict:
        with self.lock:
            self._assert_expected_revision(expected_revision)
            kit = normalize_kit(raw)
            kit = self._apply_auto_review(kit)
            if len(self.archive["kits"]) >= MAX_KITS:
                raise ApiError(400, f"最多只能保存 {MAX_KITS} 条档案。")
            if any(existing["id"] == kit["id"] for existing in self.archive["kits"]):
                raise ApiError(409, "相同的机体档案已经存在。")
            kits = [kit, *self.archive["kits"]]
            return self._commit(kits)

    def quick_update(self, kit_id: str, payload: object, expected_revision: int | None = None) -> dict:
        """Quick rating/status change from the collection grid; no re-moderation."""
        if not isinstance(payload, dict):
            raise ApiError(400, "快捷修改数据格式不正确。")
        patch: dict = {}
        if "rating" in payload:
            try:
                rating = int(round(float(payload.get("rating"))))
            except (TypeError, ValueError) as error:
                raise ApiError(400, "评分必须是 0 到 5 的数字。") from error
            patch["rating"] = max(0, min(5, rating))
        if "status" in payload:
            status = str(payload.get("status") or "").strip()
            if status not in STATUS_KEYS:
                raise ApiError(400, "制作状态不正确。")
            patch["status"] = status
        if "purchaseDate" in payload:
            patch["purchaseDate"] = normalize_date(payload.get("purchaseDate"))
        if "buildDate" in payload:
            patch["buildDate"] = normalize_date(payload.get("buildDate"))
        if "price" in payload:
            raw_price = payload.get("price")
            if raw_price in (None, ""):
                patch["price"] = None
            else:
                try:
                    patch["price"] = max(0, min(99_999_999, round(float(raw_price), 2)))
                except (TypeError, ValueError) as error:
                    raise ApiError(400, "入手价格式不正确。") from error
        if not patch:
            raise ApiError(400, "没有可修改的字段。")
        with self.lock:
            self._assert_expected_revision(expected_revision)
            for index, existing in enumerate(self.archive["kits"]):
                if existing.get("id") != kit_id:
                    continue
                kit = copy.deepcopy(existing)
                kit.update(patch)
                kit["updatedAt"] = now_iso()
                kits = list(self.archive["kits"])
                kits[index] = kit
                archive = self._commit(kits)
                return {
                    "kit": {
                        "id": kit_id,
                        "rating": kit.get("rating", 0),
                        "status": kit.get("status", "backlog"),
                        "purchaseDate": kit.get("purchaseDate", ""),
                        "buildDate": kit.get("buildDate", ""),
                        "price": kit.get("price"),
                        "updatedAt": kit.get("updatedAt", ""),
                    },
                    "revision": archive["revision"],
                }
            raise ApiError(404, "这条档案不存在，可能已在其他设备删除。")

    def update(self, kit_id: str, raw: object, expected_revision: int | None = None) -> dict:
        with self.lock:
            self._assert_expected_revision(expected_revision)
            for index, existing in enumerate(self.archive["kits"]):
                if existing["id"] == kit_id:
                    kit = normalize_kit(raw, existing=existing)
                    kit["id"] = existing["id"]
                    kit["createdAt"] = existing.get("createdAt") or kit["createdAt"]
                    kit = self._apply_auto_review(kit)
                    kits = list(self.archive["kits"])
                    kits[index] = kit
                    return self._commit(kits)
            raise ApiError(404, "这条档案不存在，可能已在其他设备删除。")

    def delete(self, kit_id: str, expected_revision: int | None = None) -> dict:
        with self.lock:
            self._assert_expected_revision(expected_revision)
            found_index = next((i for i, kit in enumerate(self.archive["kits"]) if kit["id"] == kit_id), None)
            if found_index is None:
                raise ApiError(404, "这条档案不存在，可能已在其他设备删除。")
            existing = self.archive["kits"][found_index]
            trash = self._load_trash()
            trash_id = f"trash-{uuid.uuid4().hex}"
            trash["items"].insert(0, {
                "trashId": trash_id,
                "deletedAt": now_iso(),
                "deletedAtEpoch": time.time(),
                "originalIndex": found_index,
                "kit": copy.deepcopy(existing),
            })
            trash["items"] = trash["items"][:MAX_TRASH_ITEMS]
            self._persist_trash(trash)
            kits = [kit for kit in self.archive["kits"] if kit["id"] != kit_id]
            try:
                archive = self._commit(kits)
            except ApiError:
                trash["items"] = [item for item in trash["items"] if item["trashId"] != trash_id]
                try:
                    self._persist_trash(trash)
                except ApiError:
                    pass
                raise
            return {**archive, "trashId": trash_id}

    def replace(self, raw_kits: object, expected_revision: int | None = None) -> dict:
        if not isinstance(raw_kits, list):
            raise ApiError(400, "导入数据格式不正确。")
        if len(raw_kits) > MAX_KITS:
            raise ApiError(400, f"最多只能保存 {MAX_KITS} 条档案。")

        kits: list[dict] = []
        seen_ids: set[str] = set()
        with self.lock:
            self._assert_expected_revision(expected_revision)
            for index, raw in enumerate(raw_kits):
                try:
                    kit = normalize_kit(raw)
                except ApiError as error:
                    raise ApiError(400, f"第 {index + 1} 条档案无效：{error.message}") from error
                if kit["id"] in seen_ids:
                    kit["id"] = f"kit-{uuid.uuid4().hex}"
                seen_ids.add(kit["id"])
                kit = self._apply_auto_review(kit)
                kits.append(kit)
            return self._commit(kits)


class UserArchiveManager:
    """Owns one ArchiveStore per account and the legacy archive migration."""

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = Path(data_dir)
        self.accounts_dir = self.data_dir / "accounts"
        self.accounts_dir.mkdir(parents=True, exist_ok=True)
        self.legacy_path = self.data_dir / "archive.json"
        self.lock = threading.RLock()
        self.stores: dict[str, ArchiveStore] = {}

    def archive_path(self, user_id: str) -> Path:
        return self.accounts_dir / user_id / "archive.json"

    def get_store(self, user_id: str) -> ArchiveStore:
        with self.lock:
            store = self.stores.get(user_id)
            if store is None:
                store = ArchiveStore(self.archive_path(user_id))
                self.stores[user_id] = store
            return store

    def pending_kits(self, limit: int = 120) -> list[dict]:
        items: list[dict] = []
        if not self.accounts_dir.exists():
            return items
        for account_dir in sorted(self.accounts_dir.iterdir()):
            if not account_dir.is_dir():
                continue
            archive_path = account_dir / "archive.json"
            if not archive_path.exists():
                continue
            try:
                raw = load_json(archive_path)
            except (OSError, ValueError, json.JSONDecodeError):
                continue
            kits = raw.get("kits") if isinstance(raw, dict) else None
            if not isinstance(kits, list):
                continue
            for kit in kits:
                if review_status(kit) not in {"pending", "rejected"}:
                    continue
                items.append({"userId": account_dir.name, "kit": copy.deepcopy(kit)})
                if len(items) >= limit:
                    return items
        return items

    def has_legacy(self) -> bool:
        return self.legacy_path.exists()

    def legacy_count(self) -> int:
        if not self.has_legacy():
            return 0
        try:
            raw = load_json(self.legacy_path)
            kits = raw.get("kits") if isinstance(raw, dict) else None
            return len(kits) if isinstance(kits, list) else 0
        except (OSError, ValueError, json.JSONDecodeError):
            return 0

    def claim_legacy(self, user_id: str) -> int:
        with self.lock:
            if not self.legacy_path.exists():
                return 0
            try:
                legacy = load_json(self.legacy_path)
                store = ArchiveStore(self.archive_path(user_id), initial_archive=legacy)
                self.stores[user_id] = store
                archived = self.data_dir / f"archive.claimed-{user_id[:8]}.json"
                os.replace(self.legacy_path, archived)
                count = len(store.snapshot()["kits"])
                print(f"[auth] claimed legacy archive with {count} records for account {user_id}")
                return count
            except (OSError, ValueError, json.JSONDecodeError, ApiError) as error:
                print(f"[auth] could not claim legacy archive: {error}")
                return 0


class ArchiveRequestHandler(SimpleHTTPRequestHandler):
    server_version = "GunplaArchive/3.2"
    protocol_version = "HTTP/1.1"

    def __init__(
        self,
        *args,
        users: UserStore,
        archives: UserArchiveManager,
        catalog: CatalogService,
        social: SocialStore,
        admin: AdminStore,
        announcements: AnnouncementStore,
        mail: MailSettingsStore,
        sms: SmsSettingsStore,
        feedback: FeedbackStore,
        people: PeopleStore,
        secret: bytes,
        directory: str,
        **kwargs,
    ):
        self.users = users
        self.archives = archives
        self.catalog = catalog
        self.social = social
        self.admin = admin
        self.announcements = announcements
        self.mail = mail
        self.sms = sms
        self.feedback = feedback
        self.people = people
        self.secret = secret
        super().__init__(*args, directory=directory, **kwargs)

    def log_message(self, fmt: str, *args: object) -> None:
        message = fmt % args
        if (
            "/api/archive" in message
            or "/api/health" in message
            or "/api/auth/status" in message
            or "/api/catalog/lookup" in message
            or "/api/ocr/scan" in message
            or "/api/social/" in message
        ):
            return
        super().log_message(fmt, *args)

    def end_headers(self) -> None:
        path = urlsplit(self.path).path
        suffix = Path(path).suffix.lower()
        if path.startswith("/api/"):
            cache_policy = "no-store"
        elif path == "/sw.js":
            cache_policy = "no-cache"
        elif path.startswith(("/covers/", "/assets/")) or suffix in {".png", ".jpg", ".jpeg", ".webp", ".gif"}:
            cache_policy = "public, max-age=604800, stale-while-revalidate=86400"
        elif suffix in {".js", ".css", ".svg", ".woff2"}:
            cache_policy = "public, max-age=604800, immutable"
        else:
            cache_policy = "no-cache"
        self.send_header("Cache-Control", cache_policy)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        if path == "/admin" or path.startswith(("/admin.html", "/admin.css", "/admin.js")):
            self.send_header("X-Robots-Tag", "noindex, nofollow")
        super().end_headers()

    def _try_gzip_asset(self, path: str) -> bool:
        if "gzip" not in (self.headers.get("Accept-Encoding") or "").lower():
            return False
        relative = STATIC_ASSETS.get(path)
        if not relative:
            return False
        try:
            file_path = (Path(self.directory) / relative).resolve()
            if not file_path.is_file() or Path(self.directory).resolve() not in file_path.parents:
                return False
            stat = file_path.stat()
            cache_key = (str(file_path), stat.st_mtime_ns, stat.st_size)
            with STATIC_GZIP_LOCK:
                payload = STATIC_GZIP_CACHE.get(cache_key)
                if payload is None:
                    payload = gzip.compress(file_path.read_bytes(), compresslevel=6)
                    STATIC_GZIP_CACHE.clear()
                    STATIC_GZIP_CACHE[cache_key] = payload
        except OSError:
            return False

        content_types = {
            ".html": "text/html; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".js": "text/javascript; charset=utf-8",
            ".svg": "image/svg+xml",
        }
        content_type = content_types.get(file_path.suffix.lower()) or "application/octet-stream"
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Vary", "Accept-Encoding")
        self.end_headers()
        try:
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError):
            pass
        return True

    # ---------- routing ----------
    def do_GET(self) -> None:  # noqa: N802
        path = unquote(urlsplit(self.path).path)
        if path == "/admin/":
            path = "/admin"
        if path == "/model" or path.startswith("/model/"):
            if self._try_gzip_asset("/model.html"):
                return
            self.path = "/model.html"
            super().do_GET()
            return
        if path.startswith("/api/"):
            self._handle_api("GET", path)
            return
        if (
            path == "/data"
            or path.startswith("/data/")
            or path in {
                "/serve.py",
                "/share_public.py",
                "/catalog.py",
                "/kit_match.py",
                "/catalog.json",
            }
            or path.endswith(".service")
        ):
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if self._try_gzip_asset(path):
            return
        asset = STATIC_ASSETS.get(path)
        if asset:
            self.path = "/" + asset
            super().do_GET()
            return
        super().do_GET()

    def do_HEAD(self) -> None:  # noqa: N802
        path = urlsplit(self.path).path
        if path.startswith("/api/"):
            self.send_error(HTTPStatus.METHOD_NOT_ALLOWED)
            return
        super().do_HEAD()

    def do_POST(self) -> None:  # noqa: N802
        path = urlsplit(self.path).path
        if path.startswith("/api/"):
            self._handle_api("POST", path)
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def do_PUT(self) -> None:  # noqa: N802
        path = urlsplit(self.path).path
        if path.startswith("/api/"):
            self._handle_api("PUT", path)
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def do_DELETE(self) -> None:  # noqa: N802
        path = urlsplit(self.path).path
        if path.startswith("/api/"):
            self._handle_api("DELETE", path)
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def do_PATCH(self) -> None:  # noqa: N802
        path = urlsplit(self.path).path
        if path.startswith("/api/"):
            self._handle_api("PATCH", path)
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Allow", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
        self.end_headers()

    # ---------- auth helpers ----------
    def _host_name(self) -> str:
        host = self.headers.get("Host", "").strip().lower()
        if host.startswith("["):
            return host.split("]", 1)[0] + "]"
        return host.split(":", 1)[0]

    def _is_local_request(self) -> bool:
        host = self._host_name().strip("[]")
        return host in {"127.0.0.1", "localhost", "::1"} or host.startswith("127.")

    def _cookie_secure(self) -> bool:
        forwarded = (self.headers.get("X-Forwarded-Proto") or "").lower()
        if forwarded == "https":
            return True
        visitor = (self.headers.get("CF-Visitor") or "").lower()
        if '"scheme":"https"' in visitor:
            return True
        host = self._host_name()
        return host.endswith((".lhr.life", ".localhost.run", ".trycloudflare.com"))

    def _session_cookie(self, user_id: str) -> str:
        cookie = SimpleCookie()
        cookie[SESSION_COOKIE] = create_session_token(self.secret, user_id)
        morsel = cookie[SESSION_COOKIE]
        morsel["path"] = "/"
        morsel["httponly"] = True
        morsel["samesite"] = "Lax"
        morsel["max-age"] = str(SESSION_MAX_AGE)
        if self._cookie_secure():
            morsel["secure"] = True
        return cookie.output(header="").strip()

    def _clear_session_cookie(self) -> str:
        cookie = SimpleCookie()
        cookie[SESSION_COOKIE] = ""
        morsel = cookie[SESSION_COOKIE]
        morsel["path"] = "/"
        morsel["httponly"] = True
        morsel["samesite"] = "Lax"
        morsel["max-age"] = "0"
        if self._cookie_secure():
            morsel["secure"] = True
        return cookie.output(header="").strip()

    def _cookie_user_id(self) -> str | None:
        raw_cookie = self.headers.get("Cookie")
        if not raw_cookie:
            return None
        try:
            cookie = SimpleCookie()
            cookie.load(raw_cookie)
            morsel = cookie.get(SESSION_COOKIE)
            if not morsel:
                return None
            return verify_session_token(self.secret, morsel.value)
        except CookieError:
            return None

    # ---------- independent administrator auth ----------
    def _admin_session_cookie(self, username: str) -> str:
        cookie = SimpleCookie()
        cookie[ADMIN_SESSION_COOKIE] = create_session_token(self.secret, f"admin:{username}")
        morsel = cookie[ADMIN_SESSION_COOKIE]
        morsel["path"] = "/"
        morsel["httponly"] = True
        morsel["samesite"] = "Strict"
        morsel["max-age"] = str(ADMIN_SESSION_MAX_AGE)
        if self._cookie_secure():
            morsel["secure"] = True
        return cookie.output(header="").strip()

    def _clear_admin_cookie(self) -> str:
        cookie = SimpleCookie()
        cookie[ADMIN_SESSION_COOKIE] = ""
        morsel = cookie[ADMIN_SESSION_COOKIE]
        morsel["path"] = "/"
        morsel["httponly"] = True
        morsel["samesite"] = "Strict"
        morsel["max-age"] = "0"
        if self._cookie_secure():
            morsel["secure"] = True
        return cookie.output(header="").strip()

    def _admin_subject(self) -> str | None:
        raw_cookie = self.headers.get("Cookie")
        if not raw_cookie:
            return None
        try:
            cookie = SimpleCookie()
            cookie.load(raw_cookie)
            morsel = cookie.get(ADMIN_SESSION_COOKIE)
            if not morsel:
                return None
            return verify_session_token(self.secret, morsel.value)
        except CookieError:
            return None

    def _current_admin(self) -> dict | None:
        if not self.admin.configured:
            return None
        subject = self._admin_subject()
        expected = f"admin:{self.admin.username}"
        if not subject or not hmac.compare_digest(subject, expected):
            return None
        return {"username": self.admin.username}

    def _require_admin(self) -> dict:
        admin = self._current_admin()
        if not admin:
            raise ApiError(401, "请先登录管理员后台。")
        return admin

    def _admin_login_key(self) -> str:
        forwarded = (self.headers.get("CF-Connecting-IP") or "").strip()
        return forwarded or (self.client_address[0] if self.client_address else "local")

    def _admin_login_blocked(self) -> bool:
        key = self._admin_login_key()
        now = time.time()
        with ADMIN_ATTEMPT_LOCK:
            attempts = [stamp for stamp in ADMIN_LOGIN_ATTEMPTS.get(key, []) if now - stamp < ADMIN_ATTEMPT_WINDOW]
            ADMIN_LOGIN_ATTEMPTS[key] = attempts
            return len(attempts) >= ADMIN_MAX_ATTEMPTS

    def _record_admin_failure(self) -> None:
        key = self._admin_login_key()
        now = time.time()
        with ADMIN_ATTEMPT_LOCK:
            attempts = [stamp for stamp in ADMIN_LOGIN_ATTEMPTS.get(key, []) if now - stamp < ADMIN_ATTEMPT_WINDOW]
            attempts.append(now)
            ADMIN_LOGIN_ATTEMPTS[key] = attempts

    def _clear_admin_failures(self) -> None:
        with ADMIN_ATTEMPT_LOCK:
            ADMIN_LOGIN_ATTEMPTS.pop(self._admin_login_key(), None)

    def _admin_user_rows(self) -> list[dict]:
        rows = []
        for record in self.users.admin_list():
            snapshot = self.archives.get_store(record["id"]).snapshot()
            kits = snapshot.get("kits", []) if isinstance(snapshot.get("kits"), list) else []
            owned = [kit for kit in kits if kit.get("status") != "wishlist"]
            completed = [kit for kit in kits if kit.get("status") == "completed"]
            spend = sum(float(kit.get("price") or 0) for kit in owned)
            rows.append({
                **record,
                "avatar": record.get("avatar", ""),
                "online": self.social.is_online(record["id"]),
                "kitCount": len(kits),
                "ownedCount": len(owned),
                "completedCount": len(completed),
                "spend": round(spend, 2),
                "revision": snapshot.get("revision", 0),
                "updatedAt": snapshot.get("updatedAt", ""),
            })
        rows.sort(key=lambda row: row.get("createdAt", ""), reverse=True)
        return rows

    def _current_user(self) -> dict | None:
        user_id = self._cookie_user_id()
        user = self.users.get(user_id) if user_id else None
        if user and user.get("disabled"):
            return None
        return user

    def _require_user(self) -> dict:
        user = self._current_user()
        if not user:
            raise ApiError(401, "请先登录后再操作。")
        return user

    def _assert_same_origin(self) -> None:
        origin = self.headers.get("Origin")
        if not origin:
            return
        parsed = urlsplit(origin)
        expected = self.headers.get("Host", "")
        if parsed.netloc.lower() != expected.lower():
            raise ApiError(403, "跨站请求被拒绝。")

    def _social_profile(self, user_id: str) -> dict | None:
        profile = self.users.public_profile(user_id)
        if profile:
            profile["online"] = self.social.is_online(user_id)
        return profile

    @staticmethod
    def _friend_model_summary(kit: dict) -> dict:
        photos = kit.get("photos") if isinstance(kit.get("photos"), list) else []
        progress = [stage for stage in (kit.get("progress") or []) if stage in PROGRESS_STAGES] if isinstance(kit.get("progress"), list) else []
        return {
            "id": kit.get("id", ""),
            "name": kit.get("name", ""),
            "grade": kit.get("grade", "OTHER"),
            "scale": kit.get("scale", ""),
            "series": kit.get("series", ""),
            "status": kit.get("status", "backlog"),
            "rating": kit.get("rating", 0),
            "progress": progress,
            "image": kit.get("image", ""),
            "buildDate": kit.get("buildDate", ""),
            "createdAt": kit.get("createdAt", ""),
            "photoCount": len(photos),
        }

    @staticmethod
    def _friend_model_detail(kit: dict) -> dict:
        return {
            **ArchiveRequestHandler._friend_model_summary(kit),
            "notes": kit.get("notes", ""),
            "photos": list(kit.get("photos") or [])[:6],
            "updatedAt": kit.get("updatedAt", ""),
        }

    def _serialize_posts(self, posts: list[dict], viewer_id: str | None = None) -> list[dict]:
        profiles: dict[str, dict | None] = {}
        result = []
        for post in posts:
            author_id = str(post.get("userId") or "")
            if author_id not in profiles:
                profiles[author_id] = self._social_profile(author_id)
            author = profiles[author_id]
            if not author:
                continue
            item = dict(post)
            item["author"] = author
            likes = post.get("likes") if isinstance(post.get("likes"), list) else []
            item["likesCount"] = len(likes)
            item["likedByMe"] = bool(viewer_id and viewer_id in likes)
            comments = []
            for comment in post.get("comments", []) if isinstance(post.get("comments"), list) else []:
                if not isinstance(comment, dict):
                    continue
                comment_author_id = str(comment.get("userId") or "")
                if comment_author_id not in profiles:
                    profiles[comment_author_id] = self._social_profile(comment_author_id)
                comment_author = profiles[comment_author_id]
                if not comment_author:
                    continue
                comments.append({**comment, "author": comment_author})
            item["comments"] = comments
            item["commentCount"] = len(comments)
            result.append(item)
        return result

    def _notify_email(self, recipient: dict | None, subject: str, body: str) -> bool:
        if not recipient:
            return False
        email = str(recipient.get("email") or "").strip()
        return self.mail.send(email, subject, body)

    def _email_code_digest(self, code: str) -> str:
        return hmac.new(self.secret, f"email-code:{code}".encode("utf-8"), hashlib.sha256).hexdigest()

    def _issue_email_code(self, purpose: str, user_id: str, email: str, subject: str, body: str) -> None:
        if not self.mail.configured:
            raise ApiError(503, "邮件服务尚未配置，请联系管理员在后台设置 SMTP。")
        key = f"{purpose}:{user_id}"
        now = time.time()
        with EMAIL_CODE_LOCK:
            previous = EMAIL_CODES.get(key)
            if previous and now - float(previous.get("sentAt") or 0) < EMAIL_CODE_COOLDOWN:
                wait = int(EMAIL_CODE_COOLDOWN - (now - float(previous.get("sentAt") or 0)))
                raise ApiError(429, f"请等待 {max(1, wait)} 秒后再获取验证码。")
        code = f"{secrets.randbelow(1_000_000):06d}"
        if not self.mail.send(email, subject, body.format(code=code)):
            raise ApiError(502, "验证码邮件发送失败，请检查管理员邮件配置。")
        with EMAIL_CODE_LOCK:
            EMAIL_CODES[key] = {
                "email": email.strip().casefold(),
                "digest": self._email_code_digest(code),
                "expiresAt": now + EMAIL_CODE_TTL,
                "attempts": 0,
                "sentAt": now,
            }
            cutoff = now - EMAIL_CODE_TTL
            for item_key in [item for item, value in EMAIL_CODES.items() if float(value.get("expiresAt") or 0) < cutoff]:
                EMAIL_CODES.pop(item_key, None)

    def _consume_email_code(self, purpose: str, user_id: str, email: object, code: object) -> None:
        key = f"{purpose}:{user_id}"
        email_key = str(email or "").strip().casefold()
        code_text = str(code or "").strip()
        now = time.time()
        with EMAIL_CODE_LOCK:
            record = EMAIL_CODES.get(key)
            if not record or now > float(record.get("expiresAt") or 0):
                EMAIL_CODES.pop(key, None)
                raise ApiError(400, "验证码已失效，请重新获取。")
            if record.get("email") != email_key or int(record.get("attempts") or 0) >= EMAIL_CODE_MAX_ATTEMPTS:
                EMAIL_CODES.pop(key, None)
                raise ApiError(400, "验证码不正确或尝试次数过多，请重新获取。")
            record["attempts"] = int(record.get("attempts") or 0) + 1
            expected = str(record.get("digest") or "")
            actual = self._email_code_digest(code_text)
            if not hmac.compare_digest(actual, expected):
                raise ApiError(400, "验证码不正确。")
            EMAIL_CODES.pop(key, None)

    def _phone_code_digest(self, code: str) -> str:
        return hmac.new(self.secret, f"phone-code:{code}".encode("utf-8"), hashlib.sha256).hexdigest()

    def _issue_phone_code(self, purpose: str, user_id: str, phone: str) -> None:
        if not self.sms.configured:
            raise ApiError(503, "短信服务尚未配置，请联系管理员在后台设置 SMS。")
        key = f"{purpose}:{user_id}"
        now = time.time()
        with PHONE_CODE_LOCK:
            previous = PHONE_CODES.get(key)
            if previous and now - float(previous.get("sentAt") or 0) < EMAIL_CODE_COOLDOWN:
                wait = int(EMAIL_CODE_COOLDOWN - (now - float(previous.get("sentAt") or 0)))
                raise ApiError(429, f"请等待 {max(1, wait)} 秒后再获取验证码。")
        code = f"{secrets.randbelow(1_000_000):06d}"
        if not self.sms.send(phone, code):
            raise ApiError(502, "验证码短信发送失败，请检查管理员短信配置。")
        with PHONE_CODE_LOCK:
            PHONE_CODES[key] = {
                "phone": phone.strip(),
                "digest": self._phone_code_digest(code),
                "expiresAt": now + EMAIL_CODE_TTL,
                "attempts": 0,
                "sentAt": now,
            }
            cutoff = now - EMAIL_CODE_TTL
            for item_key in [item for item, value in PHONE_CODES.items() if float(value.get("expiresAt") or 0) < cutoff]:
                PHONE_CODES.pop(item_key, None)

    def _consume_phone_code(self, purpose: str, user_id: str, phone: object, code: object) -> None:
        key = f"{purpose}:{user_id}"
        phone_key = str(phone or "").strip()
        code_text = str(code or "").strip()
        now = time.time()
        with PHONE_CODE_LOCK:
            record = PHONE_CODES.get(key)
            if not record or now > float(record.get("expiresAt") or 0):
                PHONE_CODES.pop(key, None)
                raise ApiError(400, "验证码已失效，请重新获取。")
            if record.get("phone") != phone_key or int(record.get("attempts") or 0) >= EMAIL_CODE_MAX_ATTEMPTS:
                PHONE_CODES.pop(key, None)
                raise ApiError(400, "验证码不正确或尝试次数过多，请重新获取。")
            record["attempts"] = int(record.get("attempts") or 0) + 1
            expected = str(record.get("digest") or "")
            actual = self._phone_code_digest(code_text)
            if not hmac.compare_digest(actual, expected):
                raise ApiError(400, "验证码不正确。")
            PHONE_CODES.pop(key, None)

    def _visible_post(self, user_id: str, post_id: str) -> dict:
        post = self.social.get_post(post_id)
        if not post or post.get("hidden"):
            raise ApiError(404, "这条动态不存在。")
        author_id = str(post.get("userId") or "")
        if author_id != user_id:
            if self.social.is_blocked(user_id, author_id):
                raise ApiError(403, "你们之间存在拉黑关系，无法查看这条动态。")
            if review_status(post) != "approved":
                raise ApiError(404, "这条动态尚未通过审核。")
            if not self.users.circle_visible(author_id):
                raise ApiError(403, "对方已关闭模型圈展示。")
        return post

    # ---------- api ----------
    # ---------- administrator API ----------
    def _handle_admin(self, method: str, path: str) -> None:
        if method == "GET" and path == "/api/admin/status":
            current = self._current_admin()
            self._send_json({
                "ok": True,
                "configured": self.admin.configured,
                "authenticated": bool(current),
                "profile": self.admin.profile() if current else None,
            })
            return

        if method == "POST" and path == "/api/admin/login":
            self._assert_same_origin()
            if not self.admin.configured:
                raise ApiError(503, "管理员账号尚未初始化，请先在服务器运行 admin_setup.py。")
            if self._admin_login_blocked():
                raise ApiError(429, "登录尝试次数过多，请 5 分钟后再试。")
            payload = self._read_json()
            if not isinstance(payload, dict):
                raise ApiError(400, "登录数据格式不正确。")
            if not self.admin.verify(payload.get("username"), payload.get("password")):
                self._record_admin_failure()
                raise ApiError(401, "管理员用户名或密码错误。")
            self._clear_admin_failures()
            self._send_json(
                {"ok": True, "username": self.admin.username, "profile": self.admin.profile()},
                headers={"Set-Cookie": self._admin_session_cookie(self.admin.username)},
            )
            return

        if method == "POST" and path == "/api/admin/logout":
            self._assert_same_origin()
            self._send_json(
                {"ok": True},
                headers={"Set-Cookie": self._clear_admin_cookie()},
            )
            return

        admin = self._require_admin()

        if method == "GET" and path == "/api/admin/overview":
            rows = self._admin_user_rows()
            stats = self.social.stats()
            self._send_json({
                "ok": True,
                "admin": admin["username"],
                "profile": self.admin.profile(),
                "accounts": len(rows),
                "online": sum(1 for row in rows if row.get("online")),
                "kitCount": sum(int(row.get("kitCount") or 0) for row in rows),
                "ownedCount": sum(int(row.get("ownedCount") or 0) for row in rows),
                "completedCount": sum(int(row.get("completedCount") or 0) for row in rows),
                "spend": round(sum(float(row.get("spend") or 0) for row in rows), 2),
                "social": stats,
                "announcement": self.announcements.snapshot(),
                "users": rows,
            })
            return

        if method == "GET" and path == "/api/admin/users":
            self._send_json({"ok": True, "users": self._admin_user_rows()})
            return

        if path.startswith("/api/admin/users/") and method == "POST":
            remainder = unquote(path[len("/api/admin/users/"):]).strip("/")
            if remainder.endswith("/status"):
                user_id = remainder[:-len("/status")].strip("/")
                if not user_id:
                    raise ApiError(400, "缺少用户编号。")
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "用户状态数据格式不正确。")
                disabled = bool(payload.get("disabled"))
                result = self.users.set_disabled(user_id, disabled, payload.get("reason"))
                if disabled:
                    self.social.mark_offline(user_id)
                self._send_json({"ok": True, "user": result})
                return

        if method == "GET" and path == "/api/admin/review":
            kits = []
            for item in self.archives.pending_kits(120):
                owner = self._social_profile(item.get("userId") or "")
                if not owner:
                    continue
                kits.append({"owner": owner, "kit": item.get("kit") or {}})
            posts = self.social.admin_posts(200)
            pending_posts = [post for post in posts if review_status(post) == "pending"]
            self._send_json({
                "ok": True,
                "kits": kits,
                "posts": self._serialize_posts(pending_posts, None),
                "counts": {"kits": len(kits), "posts": len(pending_posts)},
            })
            return

        if method == "POST" and path == "/api/admin/review":
            self._assert_same_origin()
            payload = self._read_json()
            if not isinstance(payload, dict):
                raise ApiError(400, "审核数据格式不正确。")
            item_type = str(payload.get("type") or "").strip()
            item_id = clean_text(payload.get("id"), 100)
            action = str(payload.get("action") or "").strip()
            if action not in {"approve", "reject"}:
                raise ApiError(400, "请选择通过或驳回。")
            status = "approved" if action == "approve" else "rejected"
            if item_type == "kit":
                owner_id = clean_text(payload.get("ownerId"), 100)
                if not owner_id or not item_id:
                    raise ApiError(400, "缺少模型档案或用户编号。")
                if not self.users.find_record_by_id(owner_id):
                    raise ApiError(404, "档案所属用户不存在。")
                kit = self.archives.get_store(owner_id).review_kit(item_id, status)
                self._send_json({"ok": True, "type": "kit", "status": status, "kit": kit})
                return
            if item_type == "post":
                if not item_id:
                    raise ApiError(400, "缺少动态编号。")
                post = self.social.set_post_review(item_id, status)
                serialized = self._serialize_posts([post], None)
                self._send_json({"ok": True, "type": "post", "status": status, "post": serialized[0] if serialized else post})
                return
            raise ApiError(400, "未知的审核内容类型。")

        if method == "GET" and path == "/api/admin/posts":
            posts = self.social.admin_posts(200)
            self._send_json({
                "ok": True,
                "posts": self._serialize_posts(posts, None),
                "hidden": sum(1 for post in posts if post.get("hidden")),
            })
            return

        if path.startswith("/api/admin/posts/") and method == "POST":
            remainder = unquote(path[len("/api/admin/posts/"):]).strip("/")
            if remainder.endswith("/visibility"):
                post_id = remainder[:-len("/visibility")].strip("/")
                if not post_id:
                    raise ApiError(400, "缺少动态编号。")
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "内容审核数据格式不正确。")
                post = self.social.set_post_hidden(post_id, bool(payload.get("hidden")))
                serialized = self._serialize_posts([post], None)
                self._send_json({"ok": True, "post": serialized[0] if serialized else post})
                return

        if method == "GET" and path == "/api/admin/announcement":
            self._send_json({"ok": True, "announcement": self.announcements.snapshot()})
            return

        if method == "PUT" and path == "/api/admin/announcement":
            self._assert_same_origin()
            payload = self._read_json()
            if not isinstance(payload, dict):
                raise ApiError(400, "公告数据格式不正确。")
            announcement = self.announcements.update(
                payload.get("enabled"),
                payload.get("text"),
                payload.get("duration"),
            )
            self._send_json({"ok": True, "announcement": announcement})
            return

        if method == "GET" and path == "/api/admin/email":
            self._send_json({"ok": True, "mail": self.mail.snapshot()})
            return

        if method == "PUT" and path == "/api/admin/email":
            self._assert_same_origin()
            payload = self._read_json()
            if not isinstance(payload, dict):
                raise ApiError(400, "邮件设置格式不正确。")
            mail = self.mail.update(
                payload.get("host"),
                payload.get("port"),
                payload.get("username"),
                payload.get("password"),
                payload.get("sender"),
                payload.get("ssl"),
            )
            self._send_json({"ok": True, "mail": mail})
            return

        if method == "POST" and path == "/api/admin/email/test":
            self._assert_same_origin()
            payload = self._read_json()
            if not isinstance(payload, dict):
                raise ApiError(400, "测试邮件数据格式不正确。")
            recipient = str(payload.get("recipient") or "").strip()
            if not EMAIL_RE.fullmatch(recipient):
                raise ApiError(400, "请输入有效的测试收件邮箱。")
            if not self.mail.configured:
                raise ApiError(400, "请先保存 SMTP 设置。")
            if not self.mail.send(
                recipient,
                "测试邮件 · 模型档案库",
                "这是一封来自模型档案库管理后台的测试邮件。\n\nSMTP 配置正常。\n",
            ):
                raise ApiError(502, "测试邮件发送失败，请检查 SMTP 配置。")
            self._send_json({"ok": True, "message": "测试邮件已发送。"})
            return

        if method == "GET" and path == "/api/admin/sms":
            self._send_json({"ok": True, "sms": self.sms.snapshot()})
            return

        if method == "PUT" and path == "/api/admin/sms":
            self._assert_same_origin()
            payload = self._read_json()
            if not isinstance(payload, dict):
                raise ApiError(400, "短信设置格式不正确。")
            sms = self.sms.update(
                payload.get("accessKeyId"),
                payload.get("accessKeySecret"),
                payload.get("signName"),
                payload.get("templateCode"),
                payload.get("regionId"),
            )
            self._send_json({"ok": True, "sms": sms})
            return

        if method == "POST" and path == "/api/admin/sms/test":
            self._assert_same_origin()
            payload = self._read_json()
            if not isinstance(payload, dict):
                raise ApiError(400, "测试短信数据格式不正确。")
            phone = str(payload.get("phone") or "").strip()
            if not PHONE_RE.fullmatch(phone):
                raise ApiError(400, "请输入有效的测试手机号。")
            if not self.sms.configured:
                raise ApiError(400, "请先保存短信设置。")
            code = f"{secrets.randbelow(1_000_000):06d}"
            if not self.sms.send(phone, code):
                raise ApiError(502, "测试短信发送失败，请检查阿里云短信配置。")
            self._send_json({"ok": True, "message": "测试短信已发送。"})
            return

        if method == "POST" and path == "/api/admin/password":
            self._assert_same_origin()
            payload = self._read_json()
            if not isinstance(payload, dict):
                raise ApiError(400, "密码数据格式不正确。")
            self.admin.change_password(payload.get("currentPassword"), payload.get("newPassword"))
            self._send_json({"ok": True, "message": "管理员密码已更新。"})
            return

        if method == "PUT" and path == "/api/admin/profile":
            self._assert_same_origin()
            payload = self._read_json()
            if not isinstance(payload, dict):
                raise ApiError(400, "管理员资料格式不正确。")
            profile = self.admin.update_profile(payload.get("nickname"), payload.get("email"))
            self._send_json({"ok": True, "profile": profile})
            return

        if method == "GET" and path == "/api/admin/feedback":
            items = []
            for item in self.feedback.list(200):
                profile = self._social_profile(item.get("userId") or "")
                items.append({**item, "user": profile})
            self._send_json({"ok": True, "feedback": items})
            return

        if method == "GET" and path == "/api/admin/reports":
            reports = []
            for item in reversed(self.social.reports(200)):
                reports.append({
                    **item,
                    "reporter": self._social_profile(item.get("reporterId") or ""),
                    "target": self._social_profile(item.get("targetId") or ""),
                })
            self._send_json({"ok": True, "reports": reports})
            return

        if method == "GET" and path == "/api/admin/people":
            self._send_json({"ok": True, "people": self.people.list()})
            return

        if method == "PUT" and path.startswith("/api/admin/people/"):
            self._assert_same_origin()
            person_id = unquote(path[len("/api/admin/people/"):]).strip("/")
            if not person_id:
                raise ApiError(400, "缺少胶圈人物编号。")
            person = self.people.update(person_id, self._read_json())
            self._send_json({"ok": True, "person": person})
            return

        raise ApiError(404, "管理员接口不存在。")

    def _handle_api(self, method: str, path: str) -> None:
        try:
            if method == "GET" and path == "/api/site/announcement":
                self._send_json({"ok": True, "announcement": self.announcements.snapshot()})
                return

            if method == "GET" and path == "/api/people":
                self._send_json({"ok": True, "people": self.people.list()})
                return

            if path.startswith("/api/admin/"):
                self._handle_admin(method, path)
                return

            if method == "GET" and path == "/api/health":
                self._send_json({
                    "ok": True,
                    "auth": True,
                    "accounts": self.users.count(),
                })
                return

            if method == "GET" and path == "/api/bootstrap":
                status = self._auth_status()
                payload = {"ok": True, "auth": status}
                user = self._current_user()
                if user:
                    payload["archive"] = self.archives.get_store(user["id"]).snapshot()
                self._send_json(payload)
                return

            if method == "GET" and path == "/api/auth/status":
                self._send_json(self._auth_status())
                return

            if method == "POST" and path == "/api/auth/register":
                self._assert_same_origin()
                self._handle_register()
                return

            if method == "POST" and path == "/api/auth/login":
                self._assert_same_origin()
                self._handle_login()
                return

            if method == "POST" and path == "/api/auth/logout":
                self._assert_same_origin()
                self._send_json(
                    {"ok": True},
                    headers={"Set-Cookie": self._clear_session_cookie()},
                )
                return

            if method == "POST" and path == "/api/auth/password/forgot/request":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "找回密码数据格式不正确。")
                username = str(payload.get("username") or "").strip()
                email = str(payload.get("email") or "").strip()
                record = self.users.find_record(username)
                matched = bool(
                    record
                    and not record.get("disabled")
                    and record.get("emailVerifiedAt")
                    and str(record.get("email") or "").strip().casefold() == email.casefold()
                )
                if matched:
                    self._issue_email_code(
                        "reset",
                        record["id"],
                        email,
                        "重置密码验证码 · 模型档案库",
                        "你正在重置模型档案库的登录密码。\n\n验证码：{code}\n\n验证码 10 分钟内有效。如果不是你本人操作，请忽略此邮件。\n",
                    )
                self._send_json({
                    "ok": True,
                    "message": "如果用户名与已绑定邮箱匹配，验证码将发送到该邮箱。",
                })
                return

            if method == "POST" and path == "/api/auth/password/forgot/verify":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "重置密码数据格式不正确。")
                username = str(payload.get("username") or "").strip()
                email = str(payload.get("email") or "").strip()
                record = self.users.find_record(username)
                if (
                    not record
                    or record.get("disabled")
                    or not record.get("emailVerifiedAt")
                    or str(record.get("email") or "").strip().casefold() != email.casefold()
                ):
                    raise ApiError(400, "用户名、绑定邮箱或验证码不正确。")
                self._consume_email_code("reset", record["id"], email, payload.get("code"))
                self.users.reset_password(record["id"], payload.get("newPassword"))
                self._send_json({"ok": True, "message": "密码已重置，请使用新密码登录。"})
                return

            user = self._require_user()

            if method == "POST" and path == "/api/auth/phone/request":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "手机绑定数据格式不正确。")
                phone = str(payload.get("phone") or "").strip()
                if not PHONE_RE.fullmatch(phone):
                    raise ApiError(400, "请输入有效的中国大陆手机号。")
                if self.users.phone_in_use(phone, user["id"]):
                    raise ApiError(409, "这个手机号已被其他账户绑定。")
                self._issue_phone_code("bind-phone", user["id"], phone)
                self._send_json({"ok": True, "message": "验证码已发送到该手机号，10 分钟内有效。"})
                return

            if method == "POST" and path == "/api/auth/phone/verify":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "手机验证数据格式不正确。")
                phone = str(payload.get("phone") or "").strip()
                if self.users.phone_in_use(phone, user["id"]):
                    raise ApiError(409, "这个手机号已被其他账户绑定。")
                self._consume_phone_code("bind-phone", user["id"], phone, payload.get("code"))
                updated = self.users.set_verified_phone(user["id"], phone)
                self._send_json({"ok": True, "user": updated, "message": "手机号绑定成功。"})
                return

            if method == "POST" and path == "/api/auth/email/request":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "邮箱绑定数据格式不正确。")
                email = str(payload.get("email") or "").strip()
                if not EMAIL_RE.fullmatch(email):
                    raise ApiError(400, "请输入有效的邮箱地址。")
                if self.users.email_in_use(email, user["id"]):
                    raise ApiError(409, "这个邮箱已被其他账户绑定。")
                self._issue_email_code(
                    "bind",
                    user["id"],
                    email,
                    "绑定邮箱验证码 · 模型档案库",
                    "你正在为模型档案库账户绑定邮箱。\n\n验证码：{code}\n\n验证码 10 分钟内有效。如果不是你本人操作，请忽略此邮件。\n",
                )
                self._send_json({"ok": True, "message": "验证码已发送到该邮箱，10 分钟内有效。"})
                return

            if method == "POST" and path == "/api/auth/email/verify":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "邮箱验证数据格式不正确。")
                email = str(payload.get("email") or "").strip()
                if self.users.email_in_use(email, user["id"]):
                    raise ApiError(409, "这个邮箱已被其他账户绑定。")
                self._consume_email_code("bind", user["id"], email, payload.get("code"))
                updated = self.users.set_verified_email(user["id"], email)
                self._send_json({"ok": True, "user": updated, "message": "邮箱绑定成功。"})
                return

            if method == "PUT" and path == "/api/auth/avatar":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "头像数据格式不正确。")
                avatar = str(payload.get("avatar") or "")
                if avatar:
                    image_reasons, _image_manual = moderation.review_image_data_url(
                        avatar,
                        Path(self.users.path).parent / "moderation-cache",
                    )
                    if image_reasons:
                        raise ApiError(400, "头像未通过自动审核：包含不适宜图片。")
                updated = self.users.update_avatar(user["id"], avatar)
                self._send_json({"ok": True, "user": updated})
                return

            if method == "POST" and path == "/api/auth/password":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "密码数据格式不正确。")
                self.users.change_password(
                    user["id"],
                    payload.get("currentPassword"),
                    payload.get("newPassword"),
                )
                self._send_json({"ok": True, "message": "密码已更新。"})
                return

            if method == "PUT" and path == "/api/auth/account":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "个人信息格式不正确。")
                updated = self.users.update_account(
                    user["id"],
                    payload.get("friendCode"),
                )
                self._send_json({"ok": True, "user": updated})
                return

            if method == "GET" and path == "/api/auth/privacy":
                self._send_json({"ok": True, "privacy": self.users.privacy(user["id"])})
                return

            if method == "PUT" and path == "/api/auth/privacy":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "隐私设置格式不正确。")
                privacy = self.users.set_privacy(
                    user["id"],
                    payload.get("showCircleToFriends"),
                    payload.get("showModelsToFriends"),
                )
                self._send_json({"ok": True, "privacy": privacy})
                return

            if method == "POST" and path == "/api/feedback":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "反馈数据格式不正确。")
                item = self.feedback.add(
                    user["id"],
                    payload.get("category"),
                    payload.get("text"),
                    payload.get("contact"),
                )
                self._send_json({"ok": True, "feedback": item}, HTTPStatus.CREATED)
                return

            if method == "GET" and path == "/api/social/blocks":
                blocked = []
                for blocked_id in self.social.blocked_ids(user["id"]):
                    profile = self._social_profile(blocked_id)
                    if profile:
                        blocked.append(profile)
                self._send_json({"ok": True, "blocked": blocked})
                return

            if method == "POST" and path == "/api/social/blocks":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "拉黑数据格式不正确。")
                target_id = clean_text(payload.get("userId"), 80)
                target = self.users.find_record_by_id(target_id)
                if not target:
                    raise ApiError(404, "用户不存在。")
                result = self.social.block_user(user["id"], target_id)
                self._send_json({"ok": True, "block": result})
                return

            if method == "DELETE" and path.startswith("/api/social/blocks/"):
                self._assert_same_origin()
                target_id = unquote(path[len("/api/social/blocks/"):]).strip("/")
                result = self.social.unblock_user(user["id"], target_id)
                self._send_json({"ok": True, "block": result})
                return

            if method == "POST" and path == "/api/social/reports":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "举报数据格式不正确。")
                target_id = clean_text(payload.get("userId"), 80)
                if not self.users.find_record_by_id(target_id):
                    raise ApiError(404, "用户不存在。")
                report = self.social.report_user(user["id"], target_id, payload.get("reason"))
                self._send_json({"ok": True, "report": report}, HTTPStatus.CREATED)
                return

            if method == "POST" and path == "/api/social/presence/heartbeat":
                self._assert_same_origin()
                self.social.touch_presence(user["id"])
                self._send_json({"ok": True, "online": True})
                return

            if method == "POST" and path == "/api/social/presence/offline":
                self._assert_same_origin()
                self.social.mark_offline(user["id"])
                self._send_json({"ok": True})
                return

            if method == "GET" and path == "/api/social/overview":
                summaries = self.social.conversation_summaries(user["id"])
                friend_entries = []
                chat_unread = 0
                for entry in self.social.friends(user["id"]):
                    profile = self._social_profile(entry["friendId"])
                    if profile:
                        summary = summaries.get(entry["friendId"], {})
                        unread = int(summary.get("unread") or 0)
                        chat_unread += unread
                        friend_entries.append({
                            **profile,
                            "remark": entry.get("remark", ""),
                            "since": entry.get("since", ""),
                            "unread": unread,
                            "lastMessage": summary.get("lastMessage"),
                        })
                incoming = []
                for request in self.social.pending_requests(user["id"]):
                    sender = self._social_profile(request.get("from"))
                    if sender:
                        incoming.append({**request, "fromUser": sender})
                outgoing = []
                for request in self.social.outgoing_requests(user["id"]):
                    target = self._social_profile(request.get("to"))
                    if target:
                        outgoing.append({**request, "toUser": target})
                self._send_json({
                    "ok": True,
                    "friends": friend_entries,
                    "incoming": incoming,
                    "outgoing": outgoing,
                    "unread": len(incoming),
                    "chatUnread": chat_unread,
                    "mailConfigured": self.mail.configured,
                })
                return

            if method == "POST" and path == "/api/social/friends/request":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "好友申请数据格式不正确。")
                code = clean_text(payload.get("friendCode"), 20)
                target = self.users.find_by_friend_code(code)
                if not target:
                    raise ApiError(404, "没有找到这个唯一ID对应的用户。")
                request = self.social.send_request(user["id"], target["id"], payload.get("message"))
                email_sent = self._notify_email(
                    self.users.find_record_by_id(target["id"]),
                    "好友申请 · 模型档案库",
                    f"{user['username']}（ID: {user.get('friendCode','')}）向你发送了好友申请。\n"
                    "登录网站，在左上角「好友」→「申请邮件」中同意或拒绝。\n",
                )
                self._send_json({"ok": True, "request": request, "emailSent": email_sent})
                return

            if method == "POST" and path == "/api/social/friends/respond":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "好友申请数据格式不正确。")
                action = str(payload.get("action") or "").strip()
                if action not in {"accept", "reject"}:
                    raise ApiError(400, "请选择同意或拒绝。")
                request = self.social.respond_request(
                    user["id"],
                    clean_text(payload.get("requestId"), 80),
                    action == "accept",
                )
                email_sent = False
                if action == "accept":
                    requester = self.users.find_record_by_id(request.get("from"))
                    if requester:
                        email_sent = self._notify_email(
                            requester,
                            "好友申请已通过 · 模型档案库",
                            f"{user['username']} 已同意你的好友申请，现在可以查看对方的模型圈了。\n",
                        )
                self._send_json({"ok": True, "request": request, "emailSent": email_sent})
                return

            if method == "PUT" and path == "/api/social/friends/remark":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "备注数据格式不正确。")
                result = self.social.set_remark(
                    user["id"],
                    clean_text(payload.get("friendId"), 80),
                    payload.get("remark"),
                )
                self._send_json({"ok": True, **result})
                return

            if method == "GET" and path.startswith("/api/social/friends/") and path.rstrip("/").endswith("/models"):
                remainder = unquote(path[len("/api/social/friends/"):]).strip("/")
                friend_id = remainder[:-len("/models")].strip("/")
                if not friend_id:
                    raise ApiError(400, "缺少好友编号。")
                if self.social.is_blocked(user["id"], friend_id):
                    raise ApiError(403, "你们之间存在拉黑关系，无法查看对方模型档案。")
                if not self.social.friendship(user["id"], friend_id):
                    raise ApiError(403, "只有好友才能查看对方的模型档案。")
                if not self.users.models_visible(friend_id):
                    raise ApiError(403, "对方已关闭模型档案查看权限。")
                query = parse_qs(urlsplit(self.path).query)
                try:
                    limit = int((query.get("limit") or ["16"])[0])
                    offset = int((query.get("offset") or ["0"])[0])
                except (TypeError, ValueError):
                    limit, offset = 16, 0
                limit = max(1, min(limit, 60))
                offset = max(0, offset)
                total, models = self.archives.get_store(friend_id).kit_summaries(limit, offset)
                self._send_json({
                    "ok": True,
                    "models": models,
                    "total": total,
                    "offset": offset,
                    "limit": limit,
                    "hasMore": offset + len(models) < total,
                })
                return

            if method == "GET" and path.startswith("/api/social/friends/") and "/models/" in path:
                remainder = unquote(path[len("/api/social/friends/"):]).strip("/")
                friend_id, _, kit_id = remainder.partition("/models/")
                if not friend_id or not kit_id:
                    raise ApiError(400, "缺少好友或模型编号。")
                if self.social.is_blocked(user["id"], friend_id):
                    raise ApiError(403, "你们之间存在拉黑关系，无法查看对方模型档案。")
                if not self.social.friendship(user["id"], friend_id):
                    raise ApiError(403, "只有好友才能查看对方的模型档案。")
                if not self.users.models_visible(friend_id):
                    raise ApiError(403, "对方已关闭模型档案查看权限。")
                kit = self.archives.get_store(friend_id).find_kit(kit_id, approved_only=True)
                if not kit:
                    raise ApiError(404, "这条模型档案不存在。")
                self._send_json({"ok": True, "model": self._friend_model_detail(kit)})
                return

            if method == "GET" and path.startswith("/api/social/friends/"):
                friend_id = unquote(path[len("/api/social/friends/"):]).strip("/")
                if not friend_id:
                    raise ApiError(400, "缺少好友编号。")
                if self.social.is_blocked(user["id"], friend_id):
                    raise ApiError(403, "你们之间存在拉黑关系，无法查看对方资料。")
                if not self.social.friendship(user["id"], friend_id):
                    raise ApiError(403, "只有好友才能查看对方的资料和模型圈。")
                profile = self._social_profile(friend_id)
                if not profile:
                    raise ApiError(404, "这个用户不存在。")
                entry = next((item for item in self.social.friends(user["id"]) if item["friendId"] == friend_id), {})
                circle_visible = self.users.circle_visible(friend_id)
                models_visible = self.users.models_visible(friend_id)
                posts = self._serialize_posts(
                    self.social.list_posts({friend_id}, limit=40, viewer_id=user["id"]) if circle_visible else [],
                    user["id"],
                )
                model_count = self.archives.get_store(friend_id).kit_count() if models_visible else 0
                self._send_json({
                    "ok": True,
                    "friend": {**profile, "remark": entry.get("remark", ""), "since": entry.get("since", "")},
                    "posts": posts,
                    "circleVisible": circle_visible,
                    "modelsVisible": models_visible,
                    "modelCount": model_count,
                })
                return

            if method == "GET" and path == "/api/social/posts":
                query = parse_qs(urlsplit(self.path).query)
                scope = (query.get("scope") or ["friends"])[0]
                if scope not in {"all", "friends"}:
                    scope = "friends"
                allowed = {user["id"]}
                if scope == "all":
                    for other_id in self.users.list_ids():
                        if other_id == user["id"]:
                            continue
                        if not self.users.circle_visible(other_id):
                            continue
                        if self.social.is_blocked(user["id"], other_id):
                            continue
                        allowed.add(other_id)
                else:
                    for friend_id in self.social.friend_ids(user["id"]):
                        if self.users.circle_visible(friend_id) and not self.social.is_blocked(user["id"], friend_id):
                            allowed.add(friend_id)
                posts = self._serialize_posts(self.social.list_posts(allowed, limit=60, viewer_id=user["id"]), user["id"])
                self._send_json({"ok": True, "scope": scope, "posts": posts})
                return

            if path.startswith("/api/social/posts/") and method == "POST":
                self._assert_same_origin()
                remainder = unquote(path[len("/api/social/posts/"):]).strip("/")
                if remainder.endswith("/like"):
                    post_id = remainder[:-len("/like")].strip("/")
                    self._visible_post(user["id"], post_id)
                    like = self.social.toggle_like(user["id"], post_id)
                    updated = self._serialize_posts([self.social.get_post(post_id)], user["id"])
                    self._send_json({"ok": True, "like": like, "post": updated[0] if updated else None})
                    return
                if remainder.endswith("/comments"):
                    post_id = remainder[:-len("/comments")].strip("/")
                    self._visible_post(user["id"], post_id)
                    payload = self._read_json()
                    if not isinstance(payload, dict):
                        raise ApiError(400, "评论数据格式不正确。")
                    comment = self.social.add_comment(user["id"], post_id, payload.get("text"))
                    self._send_json({
                        "ok": True,
                        "comment": {**comment, "author": self._social_profile(user["id"])},
                    }, HTTPStatus.CREATED)
                    return

            if path.startswith("/api/social/stickers"):
                if method == "GET" and path == "/api/social/stickers":
                    self._send_json({"ok": True, "stickers": self.social.stickers(user["id"])})
                    return
                if method == "POST" and path == "/api/social/stickers":
                    self._assert_same_origin()
                    payload = self._read_json()
                    if not isinstance(payload, dict):
                        raise ApiError(400, "表情包数据格式不正确。")
                    image = str(payload.get("image") or "").strip()
                    if not image or len(image) > MAX_KIT_PHOTO_CHARS or not DATA_IMAGE_RE.fullmatch(image):
                        raise ApiError(400, "表情图片格式不正确或过大。")
                    sticker = self.social.add_sticker(user["id"], image)
                    self._send_json({"ok": True, "sticker": sticker}, HTTPStatus.CREATED)
                    return
                if method == "DELETE" and path.startswith("/api/social/stickers/"):
                    self._assert_same_origin()
                    sticker_id = unquote(path[len("/api/social/stickers/"):]).strip("/")
                    self.social.delete_sticker(user["id"], sticker_id)
                    self._send_json({"ok": True})
                    return

            if path.startswith("/api/social/chat/"):
                friend_id = unquote(path[len("/api/social/chat/"):]).strip("/")
                if not friend_id:
                    raise ApiError(400, "缺少好友编号。")
                if not self.social.friendship(user["id"], friend_id):
                    raise ApiError(403, "只有好友之间才能聊天。")
                profile = self._social_profile(friend_id)
                if not profile:
                    raise ApiError(404, "这个用户不存在。")
                if method == "GET":
                    messages = self.social.messages_between(user["id"], friend_id, mark_read_for=user["id"])
                    entry = next((item for item in self.social.friends(user["id"]) if item["friendId"] == friend_id), {})
                    self._send_json({
                        "ok": True,
                        "friend": {**profile, "remark": entry.get("remark", "")},
                        "messages": messages,
                    })
                    return
                if method == "POST":
                    self._assert_same_origin()
                    payload = self._read_json()
                    if not isinstance(payload, dict):
                        raise ApiError(400, "消息数据格式不正确。")
                    sticker = str(payload.get("sticker") or "").strip()
                    if sticker and (len(sticker) > MAX_KIT_PHOTO_CHARS or not DATA_IMAGE_RE.fullmatch(sticker)):
                        raise ApiError(400, "表情图片格式不正确或过大。")
                    message = self.social.send_message(
                        user["id"],
                        friend_id,
                        payload.get("text"),
                        sticker,
                    )
                    self._send_json({"ok": True, "message": message}, HTTPStatus.CREATED)
                    return

            if method == "POST" and path == "/api/social/posts":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "动态数据格式不正确。")
                raw_images = payload.get("images")
                images = []
                if isinstance(raw_images, list):
                    for value in raw_images[:4]:
                        text = str(value or "").strip()
                        if not text:
                            continue
                        if len(text) > MAX_KIT_PHOTO_CHARS or not DATA_IMAGE_RE.fullmatch(text):
                            raise ApiError(400, "动态图片格式不正确或过大。")
                        images.append(text)
                post = self.social.create_post(user["id"], payload.get("text"), images)
                serialized = self._serialize_posts([post], user["id"])
                self._send_json({"ok": True, "post": serialized[0] if serialized else post}, HTTPStatus.CREATED)
                return

            if method == "DELETE" and path.startswith("/api/social/posts/"):
                self._assert_same_origin()
                post_id = unquote(path[len("/api/social/posts/"):]).strip("/")
                self.social.delete_post(user["id"], post_id)
                self._send_json({"ok": True})
                return

            store = self.archives.get_store(user["id"])

            if method == "POST" and path == "/api/ocr/scan":
                self._assert_same_origin()
                self._handle_ocr_scan(store)
                return

            if method == "POST" and path == "/api/catalog/lookup":
                self._assert_same_origin()
                payload = self._read_json()
                items = payload.get("items") if isinstance(payload, dict) else None
                if not isinstance(items, list) or not items:
                    raise ApiError(400, "请提供需要匹配的机体记录。")
                if len(items) > 20:
                    raise ApiError(400, "单次最多匹配 20 条机体记录。")
                cleaned_items = []
                for item in items:
                    if not isinstance(item, dict):
                        cleaned_items.append({})
                        continue
                    cleaned_items.append({
                        "name": clean_text(item.get("name"), 120),
                        "grade": clean_text(item.get("grade"), 12),
                        "scale": clean_text(item.get("scale"), 12),
                    })
                self._send_json({
                    "ok": True,
                    "results": self.catalog.lookup_many(cleaned_items),
                })
                return

            if method == "GET" and path == "/api/archive/revision":
                self._send_json({"ok": True, **store.revision()})
                return

            if method == "GET" and path == "/api/trash":
                self._send_json({"ok": True, "items": store.trash_list()})
                return

            if method == "DELETE" and path == "/api/trash":
                self._assert_same_origin()
                store.clear_trash()
                self._send_json({"ok": True, "items": []})
                return

            if path.startswith("/api/trash/"):
                remainder = unquote(path[len("/api/trash/"):]).strip("/")
                if method == "POST" and remainder.endswith("/restore"):
                    self._assert_same_origin()
                    trash_id = remainder[:-len("/restore")].strip("/")
                    if not trash_id:
                        raise ApiError(400, "缺少回收站记录编号。")
                    self._read_json()
                    archive = store.restore_trash(trash_id, expected_revision=self._expected_revision())
                    self._send_json({"ok": True, **archive})
                    return
                if method == "DELETE" and "/" not in remainder:
                    self._assert_same_origin()
                    if not remainder:
                        raise ApiError(400, "缺少回收站记录编号。")
                    store.purge_trash(remainder)
                    self._send_json({"ok": True, "items": store.trash_list()})
                    return

            if path.startswith("/api/archive/import/"):
                self._handle_archive_import(method, path, user, store)
                return

            if method == "GET" and path == "/api/archive":
                self._send_json(store.snapshot())
                return

            if method == "POST" and path == "/api/kits":
                self._assert_same_origin()
                archive = store.create(self._read_json(), expected_revision=self._expected_revision())
                self._send_json({"ok": True, **archive}, HTTPStatus.CREATED)
                return

            if method == "PUT" and path == "/api/archive":
                self._assert_same_origin()
                payload = self._read_json()
                if not isinstance(payload, dict):
                    raise ApiError(400, "导入数据格式不正确。")
                archive = store.replace(payload.get("kits"), expected_revision=self._expected_revision())
                self._send_json({"ok": True, **archive})
                return

            if path.startswith("/api/kits/"):
                kit_id = unquote(path[len("/api/kits/"):]).strip("/")
                if not kit_id:
                    raise ApiError(400, "缺少档案编号。")
                if method == "PUT":
                    self._assert_same_origin()
                    archive = store.update(kit_id, self._read_json(), expected_revision=self._expected_revision())
                    self._send_json({"ok": True, **archive})
                    return
                if method == "PATCH":
                    self._assert_same_origin()
                    result = store.quick_update(kit_id, self._read_json(), expected_revision=self._expected_revision())
                    self._send_json({"ok": True, **result})
                    return
                if method == "DELETE":
                    self._assert_same_origin()
                    archive = store.delete(kit_id, expected_revision=self._expected_revision())
                    self._send_json({"ok": True, **archive})
                    return

            raise ApiError(404, "未找到该 API 接口。")
        except ApiError as error:
            self._send_json({"ok": False, "error": error.message}, error.status)
        except SocialError as error:
            self._send_json({"ok": False, "error": error.message}, error.status)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as error:  # pragma: no cover - defensive fallback
            self.log_error("Unhandled API error: %s", error)
            self._send_json({"ok": False, "error": "服务器内部错误，请稍后重试。"}, 500)

    def _handle_archive_import(self, method: str, path: str, user: dict, store: ArchiveStore) -> None:
        if method in {"POST", "DELETE"}:
            self._assert_same_origin()
        base = "/api/archive/import/"
        rest = unquote(path[len(base):]).strip("/")
        if not rest:
            raise ApiError(404, "未找到该 API 接口。")

        if rest == "start":
            if method != "POST":
                raise ApiError(404, "未找到该 API 接口。")
            self._read_json()
            now = time.time()
            upload_id = secrets.token_urlsafe(24)
            with IMPORT_SESSIONS_LOCK:
                expired = [
                    key for key, session in IMPORT_SESSIONS.items()
                    if now - float(session.get("createdAt", 0)) > IMPORT_SESSION_TTL_SECONDS
                ]
                for key in expired:
                    IMPORT_SESSIONS.pop(key, None)
                IMPORT_SESSIONS[upload_id] = {
                    "userId": user["id"],
                    "createdAt": now,
                    "kits": [],
                    "bytes": 0,
                }
            self._send_json({
                "ok": True,
                "uploadId": upload_id,
                "ttlSeconds": IMPORT_SESSION_TTL_SECONDS,
            })
            return

        parts = rest.split("/")
        upload_id = parts[0]
        action = parts[1] if len(parts) > 1 else ""
        if action not in {"", "chunk", "commit"} or len(parts) > 2:
            raise ApiError(404, "未找到该 API 接口。")
        if method == "DELETE":
            if action:
                raise ApiError(404, "未找到该 API 接口。")
            with IMPORT_SESSIONS_LOCK:
                session = IMPORT_SESSIONS.get(upload_id)
                if not session or session.get("userId") != user["id"]:
                    raise ApiError(404, "恢复会话不存在或已过期。")
                IMPORT_SESSIONS.pop(upload_id, None)
            self._send_json({"ok": True})
            return
        if method != "POST" or action not in {"chunk", "commit"}:
            raise ApiError(404, "未找到该 API 接口。")

        now = time.time()
        with IMPORT_SESSIONS_LOCK:
            session = IMPORT_SESSIONS.get(upload_id)
            if not session or session.get("userId") != user["id"]:
                raise ApiError(404, "恢复会话不存在或已过期。")
            if now - float(session.get("createdAt", 0)) > IMPORT_SESSION_TTL_SECONDS:
                IMPORT_SESSIONS.pop(upload_id, None)
                raise ApiError(404, "恢复会话已过期，请重新导入。")

        if action == "chunk":
            payload = self._read_json()
            kits = payload.get("kits") if isinstance(payload, dict) else None
            if not isinstance(kits, list) or not kits:
                raise ApiError(400, "分批恢复数据格式不正确。")
            if any(not isinstance(kit, dict) for kit in kits):
                raise ApiError(400, "分批恢复数据包含无效档案。")
            chunk_bytes = len(json.dumps(kits, ensure_ascii=False).encode("utf-8"))
            with IMPORT_SESSIONS_LOCK:
                session = IMPORT_SESSIONS.get(upload_id)
                if not session or session.get("userId") != user["id"]:
                    raise ApiError(404, "恢复会话不存在或已过期。")
                if len(session["kits"]) + len(kits) > MAX_KITS:
                    raise ApiError(400, f"最多只能保存 {MAX_KITS} 条档案。")
                if int(session["bytes"]) + chunk_bytes > MAX_IMPORT_SESSION_BYTES:
                    raise ApiError(413, "备份文件过大，无法恢复。")
                session["kits"].extend(kits)
                session["bytes"] = int(session["bytes"]) + chunk_bytes
                total = len(session["kits"])
            self._send_json({"ok": True, "received": len(kits), "total": total})
            return

        self._read_json()
        with IMPORT_SESSIONS_LOCK:
            session = IMPORT_SESSIONS.get(upload_id)
            if not session or session.get("userId") != user["id"]:
                raise ApiError(404, "恢复会话不存在或已过期。")
            kits = list(session["kits"])
        archive = store.replace(kits, expected_revision=self._expected_revision())
        with IMPORT_SESSIONS_LOCK:
            IMPORT_SESSIONS.pop(upload_id, None)
        self._send_json({"ok": True, **archive})

    def _auth_status(self) -> dict:
        user = self._current_user()
        legacy = self.archives.has_legacy()
        local = self._is_local_request()
        accounts = self.users.count()
        status = {
            "authenticated": bool(user),
            "accounts": accounts,
            "canRegister": not legacy or local,
            "setupRequired": legacy and not local,
            "claimableLegacy": legacy and local,
            "legacyKitCount": self.archives.legacy_count() if local else 0,
            "localUrl": f"http://127.0.0.1:{self.server.server_address[1]}/",
        }
        if user:
            status["user"] = user
        return status

    def _handle_register(self) -> None:
        legacy = self.archives.has_legacy()
        local = self._is_local_request()
        if legacy and not local:
            raise ApiError(403, "网站尚未完成初始化。请先在服务器所在电脑上完成首次注册。")

        payload = self._read_json()
        if not isinstance(payload, dict):
            raise ApiError(400, "注册数据格式不正确。")
        user = self.users.create(payload.get("username"), payload.get("password"), payload.get("friendCode"))
        claimed = 0
        if local and self.archives.has_legacy():
            claimed = self.archives.claim_legacy(user["id"])
        self._send_json(
            {"ok": True, "user": user, "claimed": claimed},
            HTTPStatus.CREATED,
            headers={"Set-Cookie": self._session_cookie(user["id"])},
        )

    def _handle_login(self) -> None:
        payload = self._read_json()
        if not isinstance(payload, dict):
            raise ApiError(400, "登录数据格式不正确。")
        user = self.users.authenticate(payload.get("username"), payload.get("password"))
        if not user:
            time.sleep(0.25)
            raise ApiError(401, "用户名或密码错误。")
        self._send_json(
            {"ok": True, "user": user},
            headers={"Set-Cookie": self._session_cookie(user["id"])},
        )

    def _expected_revision(self) -> int | None:
        raw = self.headers.get("X-Expected-Revision")
        if raw is None or str(raw).strip() == "":
            return None
        try:
            value = int(str(raw).strip())
        except (TypeError, ValueError) as error:
            raise ApiError(400, "数据版本号格式不正确。") from error
        if value < 0:
            raise ApiError(400, "数据版本号格式不正确。")
        return value

    def _read_json(self) -> object:
        raw_length = self.headers.get("Content-Length")
        if not raw_length:
            raise ApiError(411, "缺少内容长度。")
        try:
            length = int(raw_length)
        except ValueError as error:
            raise ApiError(400, "内容长度无效。") from error
        if length <= 0:
            raise ApiError(400, "请求内容不能为空。")
        if length > MAX_BODY_BYTES:
            raise ApiError(413, f"请求内容不能超过 {MAX_BODY_BYTES // (1024 * 1024)}MB。")
        body = self.rfile.read(length)
        try:
            return json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise ApiError(400, "JSON 数据格式不正确。") from error

    def _read_raw_body(self, limit: int) -> bytes:
        raw_length = self.headers.get("Content-Length")
        if not raw_length:
            raise ApiError(411, "缺少内容长度。")
        try:
            length = int(raw_length)
        except ValueError as error:
            raise ApiError(400, "内容长度无效。") from error
        if length <= 0:
            raise ApiError(400, "请求内容不能为空。")
        if length > limit:
            raise ApiError(413, f"截图不能超过 {limit // (1024 * 1024)}MB。")
        return self.rfile.read(length)

    def _handle_ocr_scan(self, store: ArchiveStore) -> None:
        """识别一张订单截图，返回候选档案（不直接写入）。"""
        client = (self.client_address[0] if self.client_address else "") or ""
        if not (client in {"127.0.0.1", "::1"} or client.startswith("127.")):
            raise ApiError(403, "订单截图识别只支持在网站所在的这台电脑上使用。")
        content_type = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        suffix = OCR_CONTENT_TYPES.get(content_type)
        if not suffix:
            raise ApiError(415, "只支持 PNG、JPG、WebP、BMP、TIFF 格式的订单截图。")
        payload = self._read_raw_body(MAX_OCR_BYTES)
        if len(payload) < 128:
            raise ApiError(400, "截图内容为空。")

        cache_dir = self.catalog.data_dir / "ocr-cache"
        query = parse_qs(urlsplit(self.path).query)
        refresh = str((query.get("refresh") or ["0"])[0]).lower() in {"1", "true", "yes", "on"}
        try:
            data = ocr_import.scan_image_bytes(payload, suffix, cache_dir, refresh=refresh)
        except ocr_import.OcrError as error:
            raise ApiError(503, f"订单截图识别失败：{error}") from error
        except OSError as error:
            raise ApiError(500, f"订单截图保存失败：{error}") from error

        snapshot = store.snapshot()
        existing = {
            auto_import.kit_key(kit) for kit in snapshot.get("kits", []) if isinstance(kit, dict)
        }
        items = []
        for entry in ocr_import.scan_ocr_data(self.catalog, data):
            kit = entry["kit"]
            image = str(kit.get("image") or "")
            if image.startswith("/") and not (ROOT / image.lstrip("/")).exists():
                kit["image"] = ""
            kit["id"] = f"kit-{uuid.uuid4().hex[:12]}"
            kit["createdAt"] = now_iso()
            kit["updatedAt"] = kit["createdAt"]
            items.append(
                {
                    "kit": kit,
                    "price": entry["price"],
                    "official": entry["meta"]["official"],
                    "source": entry["meta"]["source"],
                    "notes": entry["meta"]["notes"],
                    "raw": entry["raw"],
                    "candidate": entry["candidate"],
                    "matched": entry["matched"],
                    "coverTitle": entry.get("coverTitle", ""),
                    "suggestedImage": entry.get("suggestedImage", ""),
                    "needsReview": entry.get("needsReview", False),
                    "duplicate": auto_import.kit_key(kit) in existing,
                }
            )
        self._send_json({"ok": True, "items": items, "count": len(items)})

    def _send_json(
        self,
        data: object,
        status: int = 200,
        headers: dict[str, str] | None = None,
    ) -> None:
        raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        compressed = False
        if len(raw) >= 1024 and "gzip" in (self.headers.get("Accept-Encoding") or "").lower():
            raw = gzip.compress(raw, compresslevel=6)
            compressed = True
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        if compressed:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        try:
            self.wfile.write(raw)
        except (BrokenPipeError, ConnectionResetError):
            pass


def detect_lan_ip() -> str | None:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        return sock.getsockname()[0]
    except OSError:
        return None
    finally:
        sock.close()


def find_free_port(preferred: int) -> int:
    for port in range(preferred, preferred + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                probe.bind(("127.0.0.1", port))
            except OSError:
                continue
            return port
    raise RuntimeError("No free port available near the requested port.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the MODEL ARCHIVE website with accounts.")
    parser.add_argument("--port", type=int, default=8000, help="Preferred port (default: 8000)")
    parser.add_argument("--lan", action="store_true", help="Also allow access from the local network")
    parser.add_argument("--no-browser", action="store_true", help="Do not open a browser automatically")
    parser.add_argument("--data-dir", type=Path, help="Override the data directory")
    args = parser.parse_args()

    data_dir = (args.data_dir or (ROOT / "data")).resolve()
    data_dir.mkdir(parents=True, exist_ok=True)
    users = UserStore(data_dir / "users.json")
    archives = UserArchiveManager(data_dir)
    catalog = CatalogService(ROOT, data_dir)
    social = SocialStore(data_dir / "social.json")
    admin = AdminStore(data_dir / "admin.json")
    announcements = AnnouncementStore(data_dir / "announcement.json")
    mail = MailSettingsStore(data_dir / "email.json")
    sms = SmsSettingsStore(data_dir / "sms.json")
    feedback = FeedbackStore(data_dir / "feedback.json")
    people = PeopleStore(data_dir / "people.json")
    secret = load_or_create_secret(data_dir / "session-secret.key")

    port = find_free_port(args.port)
    host = "0.0.0.0" if args.lan else "127.0.0.1"
    handler = partial(
        ArchiveRequestHandler,
        directory=str(ROOT),
        users=users,
        archives=archives,
        catalog=catalog,
        social=social,
        admin=admin,
        announcements=announcements,
        mail=mail,
        sms=sms,
        feedback=feedback,
        people=people,
        secret=secret,
    )
    server = ThreadingHTTPServer((host, port), handler)
    server.daemon_threads = True
    local_url = f"http://127.0.0.1:{port}/"

    print("=" * 62)
    print("  MODEL ARCHIVE / 模型档案库 · 账户版")
    print(f"  本机地址：{local_url}")
    print(f"  数据目录：{data_dir}")
    print(f"  已注册账户：{users.count()}")
    print("  账户数据互相隔离；密码使用 PBKDF2-SHA256 加盐哈希存储")
    if archives.has_legacy():
        print(f"  待继承旧档案：{archives.legacy_count()} 条（首次本机注册时自动接收）")
    if args.lan:
        lan_ip = detect_lan_ip()
        if lan_ip:
            print(f"  局域网地址：http://{lan_ip}:{port}/")
        else:
            print("  局域网地址：未检测到有效 IPv4 地址")
    print("  按 Ctrl+C 停止服务")
    print("=" * 62)

    if not args.no_browser:
        threading.Timer(0.7, lambda: webbrowser.open(local_url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止服务。")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
