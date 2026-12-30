"""Shared identity checks for OCR titles, catalogue records and box art."""
from __future__ import annotations

import re
import unicodedata

_GRADE = re.compile(
    r"(?<![A-Z0-9])(?:HG(?:UC|CE|AC|FC|BF|BD|GBM|TWFM|IBO|PO|AW|AGE|WFM|00)?|"
    r"MGEX|MGSD|MG|PGU|PG|RG|EG|SDCS|SD|MEGA(?:\s*SIZE)?|FM|FULL\s*MECHANICS|RE/?100)"
    r"(?![A-Z])", re.I,
)
_SCALE = re.compile(r"(?<!\d)1\s*[/：:]\s*(144|100|60|48|35|72|400)(?!\d)")
# A quantity such as x1, a year or an order number must not be a model code.
_CODE = re.compile(
    r"(?<![A-Z0-9])(?:[A-Z]{2,7}-(?:[A-Z]{0,3})\d{1,4}(?:[A-Z]{1,3}\d?(?![A-Z]))?"
    r"(?:-(?:[A-ZΝν]{0,3})\d{1,4}[A-Z]?)?(?:\[[A-Z]\])?|"
    r"(?:RX|RGM|MSN|MS|AMS|AMX|RMS|ZGMFX|GATX|GN|XVX|ASW|STTS|EZ)\d{1,4}[A-Z]{0,2})"
    r"(?!\d)", re.I,
)
# These modifiers distinguish releases even when the base model code is identical.
_VARIANTS = {
    "ka": r"卡版|ver[. \-]*ka\b|ver[. \-]*ka(?=[\u3400-\u9fff])",
    "rebuild": r"改修型?|rebuild",
    "revive": r"新生(?:版)?|revive",
    "clear": r"透明|彩透|\bclear\b",
    "plated": r"电镀|镀膜|\bplated\b",
    "fullarmor": r"全装甲|全装备|full[\s-]*armou?r",
    "ew": r"无尽的华尔兹|endless waltz|(?<![a-z])ew(?![a-z])",
    "zero": r"零式|飞翼零|(?<![a-z])zero(?![a-z])",
    "zeon": r"吉翁|吉分|自护|吉恩|zeon",
    "efsf": r"联邦|efsf|earth federation",
    "f2": r"(?<![a-z])f-?2(?!\d)|ms-?06f2",
    "rezin": r"雷兹|雷将|列兹|rezin",
    "papillon": r"蝶影|巴比隆|papillon",
    "ff": r"93[\s-]*ff|福冈|福岡",
    "custom": r"特装型|专用|custom",
    "limited": r"限定|限量|网限|p[- ]?bandai|(?<![a-z])pb(?![a-z])|limited",
    "resonance": r"共鸣|共振|resonance",
    "destroy": r"毁灭模式|破坏模式|destroy mode",
    "unicorn_mode": r"独角兽模式|unicorn mode",
    "axis": r"阿克西斯|阿克西斯冲击|axis shock",
    "mgex": r"mgex", "mgsd": r"mgsd", "pgu": r"(?<![a-z])pgu(?![a-z])|unleashed",
    "fm": r"full\s*mechanics|(?<![a-z])fm(?![a-z])", "re100": r"re/?100",
}
_VARIANTS = {key: re.compile(expr, re.I) for key, expr in _VARIANTS.items()}
GRADE_VARIANTS = {"mgex", "mgsd", "pgu", "fm", "re100"}
_VERSION = re.compile(r"(?<!\d)(?:ver[.\s]*)?([1-9]\.\d+)(?!\d)", re.I)


def normalize_text(value: str) -> str:
    text = unicodedata.normalize("NFKC", str(value or ""))
    text = re.sub(r"[‐‑‒–—−﹣]", "-", text)
    text = re.sub(r"(?<=[A-Za-z0-9])\s*-\s*(?=[A-Za-z0-9ν])", "-", text)
    text = re.sub(r"(?<![A-Za-z])([HMRPE])\s+G(?![A-Za-z])", r"\1G", text, flags=re.I)
    text = re.sub(r"(?<![A-Za-z])R\s+X(?=[ -]*\d)", "RX", text, flags=re.I)
    text = re.sub(r"(?<![A-Za-z])RX[ -]?78[ -]?2(?![0-9])", "RX-78-2", text, flags=re.I)
    text = re.sub(r"(?<![A-Za-z])(ZGMF|GAT)[ -]?X\s*(\d{1,3}[A-Za-z]?)", r"\1-X\2", text, flags=re.I)
    text = _SCALE.sub(r"1/\1", text)
    return " ".join(text.split())


def grade_tokens(text: str) -> list[str]:
    return [m[0].upper() for m in _GRADE.finditer(normalize_text(text))]


def title_grade(text: str) -> str:
    match = _GRADE.search(normalize_text(text))
    return match.group().upper() if match else ""


def title_scale(text: str) -> str:
    match = _SCALE.search(normalize_text(text))
    return "1/" + match[1] if match else ""


def title_scales(text: str) -> set[str]:
    return {"1/" + size for size in _SCALE.findall(normalize_text(text))}


def model_numbers(text: str) -> list[str]:
    text = _GRADE.sub(" ", normalize_text(text))
    return list(dict.fromkeys(m[0] for m in _CODE.finditer(text)))


def model_codes(text: str) -> set[str]:
    return {re.sub(r"[-\[\]]", "", code).casefold() for code in model_numbers(text)}


def variants(text: str) -> set[str]:
    text = normalize_text(text)
    return {key for key, pat in _VARIANTS.items() if pat.search(text)} | set(_VERSION.findall(text))


def _compact(text: str) -> str:
    return re.sub(r"[^a-z0-9\u3400-\u9fffν]", "", text.casefold())


def bare_name(text: str) -> str:
    return _SCALE.sub(" ", _GRADE.sub(" ", normalize_text(text))).strip()


def name_key(text: str) -> str:
    """Exact local aliases retain codes, versions and faction labels."""
    return _compact(re.sub(r"万代|(?<![a-z-])bandai|拼装模型", "", bare_name(text), flags=re.I))


def _identity(text: str, aliases) -> str:
    text = _CODE.sub(" ", bare_name(text)).casefold()
    text = re.sub(r"(?<=[\u3400-\u9fff])[·•](?=[\u3400-\u9fff])", "", text)
    text = re.sub(r"hi[- ]?(?:ν|nu)|海牛", "hinu", text)
    text = re.sub(r"ν|牛高达", "nu gundam", text)
    text = re.sub(r"飞翼高达零式|飞翼零式", "wing gundam zero", text)
    text = re.sub(r"蝶影卡碧尼(?:巴比隆)?|卡碧尼巴比隆", "qubeley papillon", text)
    for cn, en in aliases:
        if cn.casefold() in text:
            text = text.replace(cn.casefold(), " " + en.casefold() + " ")
    text = re.sub(r"万代|bandai|拼装|模型|高达|gundam|gunpla|盒绘|封面|box[\s-]*art", " ", text)
    text = re.sub(r"改修型?", "rebuild", text)
    text = re.sub(r"卡版", "ver.ka", text)
    text = re.sub(r"ver[. ]*(?=\d)", "", text)
    return _compact(text)


def identity_score(wanted: str, found: str, aliases) -> int:
    """Require actual suit evidence. An overlapping grade, scale or 'Gundam' scores zero."""
    if not wanted or not found:
        return 0
    # A few names encode the model number itself.
    wanted = re.sub("元祖(?:高达)?", " RX-78-2 ", wanted)
    found = re.sub("元祖(?:高达)?", " RX-78-2 ", found)
    a, b = model_codes(wanted), model_codes(found)
    if a and b and a != b:
        return 0
    if variants(wanted) != variants(found):
        return 0
    left, right = _identity(wanted, aliases), _identity(found, aliases)
    same_code = bool(a and a == b)
    if not same_code and (left in {"verka", "revive", "rebuild", "custom"} or
                          (left.isdigit() and left != "00")):
        return 0
    if left and left == right:
        return 16 if same_code else 12
    if same_code and (not left or not right):
        return 14
    # A model code is not a license to ignore a contradicting title or variant.
    return 0
