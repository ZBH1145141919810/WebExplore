"""Automatic content moderation for user-uploaded text and images.

Text is checked against a small illegal-content ruleset. Image uploads are
checked with NudeDetector (ONNX) when available; when the detector is not
installed the caller can fall back to manual review. This module intentionally
keeps no user content after the check.
"""
from __future__ import annotations

import base64
import binascii
import re
import tempfile
import threading
import unicodedata
from pathlib import Path

MAX_IMAGE_BYTES = 8 * 1024 * 1024
DATA_IMAGE_RE = re.compile(r"^data:image/(png|jpe?g|webp|gif);base64,(.*)$", re.IGNORECASE | re.DOTALL)

# Illegal / high-risk text categories. Keep patterns conservative to avoid
# blocking normal model names such as "自由高达" or "强袭".
TEXT_RULES = (
    (
        "疑似色情内容",
        re.compile(
            r"色情|裸聊|约炮|卖淫|嫖娼|援交|黄片|成人视频|性服务|裸照|全裸|"
            r"性器官|做爱|口交|性交|淫秽|porn|nsfw|hentai|r18|18禁|"
            r"(?<![a-z])sex(?![a-z])",
            re.IGNORECASE,
        ),
    ),
    (
        "疑似毒品内容",
        re.compile(r"毒品|冰毒|海洛因|大麻|摇头丸|k粉|麻古|吸毒|贩毒|制毒", re.IGNORECASE),
    ),
    (
        "疑似赌博内容",
        re.compile(r"赌博|博彩|网赌|赌场|六合彩|时时彩|百家乐|赌球|下注", re.IGNORECASE),
    ),
    (
        "疑似武器内容",
        re.compile(r"枪支|弹药|炸药|爆炸物|管制刀具|仿真枪|军火|雷管", re.IGNORECASE),
    ),
    (
        "疑似诈骗或非法交易",
        re.compile(
            r"诈骗|洗钱|刷单|代开发票|办证|假证|黑客|木马|外挂|代考|"
            r"出售个人信息|买卖身份证",
            re.IGNORECASE,
        ),
    ),
    (
        "疑似暴力内容",
        re.compile(r"杀人|肢解|虐待|自残|自杀|血腥", re.IGNORECASE),
    ),
)

NSFW_THRESHOLDS = {
    "FEMALE_GENITALIA_EXPOSED": 0.25,
    "MALE_GENITALIA_EXPOSED": 0.25,
    "ANUS_EXPOSED": 0.25,
    "FEMALE_BREAST_EXPOSED": 0.50,
    "BUTTOCKS_EXPOSED": 0.45,
}

_NSFW_LOCK = threading.RLock()
_NSFW_DETECTOR = None
_NSFW_UNAVAILABLE = False


def _normalize_text(value: object) -> str:
    text = unicodedata.normalize("NFKC", str(value or "")).lower()
    text = re.sub(r"[\u200b-\u200f\u2060\ufeff]", "", text)
    return text


def review_text(*values: object) -> list[str]:
    """Return deduplicated moderation reasons for all text fields."""
    raw = _normalize_text(" ".join(str(value or "") for value in values))
    compact = re.sub(r"[^0-9a-z\u3400-\u9fff]+", "", raw)
    reasons: list[str] = []
    for label, pattern in TEXT_RULES:
        if pattern.search(raw) or pattern.search(compact):
            reasons.append(label)
    return reasons


def _decode_data_image(value: object) -> tuple[bytes, str] | None:
    text = str(value or "").strip()
    match = DATA_IMAGE_RE.fullmatch(text)
    if not match:
        return None
    kind = match.group(1).lower()
    try:
        data = base64.b64decode(match.group(2), validate=False)
    except (ValueError, binascii.Error):
        return None
    if not data or len(data) > MAX_IMAGE_BYTES:
        return None
    suffix = ".jpg" if kind in {"jpg", "jpeg"} else f".{kind}"
    return data, suffix


def _detector():
    global _NSFW_DETECTOR, _NSFW_UNAVAILABLE
    if _NSFW_UNAVAILABLE:
        return None
    if _NSFW_DETECTOR is not None:
        return _NSFW_DETECTOR
    with _NSFW_LOCK:
        if _NSFW_DETECTOR is not None:
            return _NSFW_DETECTOR
        try:
            from nudenet import NudeDetector

            _NSFW_DETECTOR = NudeDetector()
        except Exception:  # optional dependency / model unavailable
            _NSFW_UNAVAILABLE = True
            return None
    return _NSFW_DETECTOR


def review_image_data_url(value: object, cache_dir: Path) -> tuple[list[str], bool]:
    """Return (reasons, needs_manual_review) for one data-URL image."""
    decoded = _decode_data_image(value)
    if not decoded:
        return [], False
    data, suffix = decoded
    cache_dir = Path(cache_dir)
    cache_dir.mkdir(parents=True, exist_ok=True)
    handle = tempfile.NamedTemporaryFile(dir=cache_dir, suffix=suffix, delete=False)
    path = Path(handle.name)
    try:
        handle.write(data)
        handle.close()
        detector = _detector()
        if detector is None:
            return [], True
        with _NSFW_LOCK:
            try:
                result = detector.detect(str(path))
            except Exception:
                return [], True
        reasons = []
        for item in result or []:
            if not isinstance(item, dict):
                continue
            label = str(item.get("class") or "")
            threshold = NSFW_THRESHOLDS.get(label)
            if threshold is None:
                continue
            try:
                score = float(item.get("score") or 0)
            except (TypeError, ValueError):
                continue
            if score >= threshold:
                reasons.append("疑似不适宜图片")
                break
        return reasons, False
    finally:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass


def review_images(values: object, cache_dir: Path) -> tuple[list[str], bool]:
    if not isinstance(values, (list, tuple)):
        values = [values]
    reasons: list[str] = []
    manual = False
    for value in values:
        text = str(value or "").strip()
        if not text:
            continue
        if re.match(r"^https?://", text, re.IGNORECASE):
            # Remote URLs are not downloaded automatically; let an admin verify.
            manual = True
            continue
        image_reasons, image_manual = review_image_data_url(text, cache_dir)
        reasons.extend(image_reasons)
        manual = manual or image_manual
    return reasons, manual


def verdict(reasons: list[str], manual: bool = False) -> dict:
    if reasons:
        status = "rejected"
    elif manual:
        status = "pending"
    else:
        status = "approved"
    unique = []
    for reason in reasons:
        if reason not in unique:
            unique.append(reason)
    return {
        "status": status,
        "reviewSource": "auto",
        "reason": "；".join(unique),
    }


def review_kit(kit: dict, cache_dir: Path) -> dict:
    reasons = review_text(
        kit.get("name"),
        kit.get("series"),
        kit.get("notes"),
        kit.get("channel"),
    )
    image_values = [kit.get("image")]
    photos = kit.get("photos")
    if isinstance(photos, list):
        image_values.extend(photos)
    image_reasons, manual = review_images(image_values, cache_dir)
    reasons.extend(image_reasons)
    return verdict(reasons, manual)


def review_post(text: object, images: object, cache_dir: Path) -> dict:
    reasons = review_text(text)
    image_reasons, manual = review_images(images, cache_dir)
    reasons.extend(image_reasons)
    return verdict(reasons, manual)


def review_comment(text: object) -> dict:
    return verdict(review_text(text))
