#!/usr/bin/env python3
"""从订单截图批量自动录入高达模型信息（名称 / 级别 / 比例 / 作品出处 / 盒绘）。

把淘宝、拼多多、京东等平台的订单截图放进文件夹，然后运行：

    python ocr_import.py 订单截图/
    python ocr_import.py 订单1.png 订单2.png

脚本用 Windows 自带的 OCR（Windows.Media.Ocr，中文语言包）识别截图文字，
从订单卡片里找出商品标题，拆出机体名、级别和比例，再调用 catalog.py 的资料库与
联网查询补全作品出处和官方盒绘，最后生成可直接用网站「导入」按钮载入的 JSON 备份。

识别结果会先写到 CSV 报告里（含 OCR 原文和匹配到的候选名），核对后再导入网站。
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import importlib.util
import json
import locale
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

import kit_match as km
from catalog import ACCESSORY_WORDS, ALIASES, CatalogService  # noqa: E402

from auto_import import (  # noqa: E402
    CJK_RE,
    GRADE_KEYS,
    GRADE_PATTERNS,
    SCALE_RE,
    STATUS_KEYS,
    STATUS_LABELS,
    build_kit,
    find_merge_source,
    kit_key,
    load_kits,
    norm_key,
    now_iso,
    strip_official_prefix,
    write_json_atomic,
)

OCR_SCRIPT = ROOT / "ocr_win.ps1"
IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".bmp", ".webp", ".tif", ".tiff"}
DEFAULT_LANGUAGE = "zh-Hans-CN"
OCR_PIPELINE_VERSION = "rapidocr-precise-8"

# 订单页面上的界面文案：出现在一个文本块里就说明它不是商品标题。
UI_NOISE = [
    "订单号",
    "实付",
    "商品快照",
    "交易成功",
    "已签收",
    "联系商家",
    "申请退款",
    "查看物流",
    "追加评价",
    "再次拼单",
    "以上商品已售罄",
    "推荐",
    "查看更多",
    "展开",
    "复制",
    "免运费",
    "价保",
    "先用后付",
    "限购",
    "好评",
    "猜你喜欢",
    "运费险",
    "客服",
    "退款",
    "评价",
    "店铺",
    "发货",
    "签收",
    "合计",
    "共1件",
    "共2件",
    "共3件",
    "未拆封",
    "盒损",
    "售后",
    "个人卖家",
    "盒控",
    "官瑕",
    "不退不换",
    "去逛逛",
    "百亿补贴",
    "百亿外贴",
    "百亿外",
    "百亿孙贴",
    "补贴",
]

# 商品标题里的营销词 / 品类词，放进档案名称前要清掉。
TITLE_NOISE = [
    "拼装模型",
    "模型玩具",
    "高达创战者",
    "高达创形者",
    "高达创制",
    "高达创战",
    "创战者",
    "创形者",
    "拼装",
    "模型",
    "万代",
    "BANDAI",
    "バンダイ",
    "现货",
    "全新",
    "包邮",
    "百亿补贴",
    "百亿外贴",
    "百亿外",
    "品牌",
    "旗舰店",
    "官方",
    "正版",
    "国产",
    "代理版",
    "日版",
    "台版",
    "再版",
    "特价",
    "预售",
    "散货",
    "补件",
    "同款",
    "赠品",
    "万代南梦宫",
    "模型店",
    "意勿拍",
    "勿拍",
    "介意勿拍",
    "不喜勿拍",
    "非诚勿扰",
    "拍前咨询",
    "下单前咨询",
]

PRICE_RE = re.compile(r"[¥￥]\s*\d+(?:\s*[.．·,]\s*\d{1,2})?\s*(?:℃|°C|元)?")
PAID_RE = re.compile(r"实付[款]?[：:]?\s*[¥￥]\s*(\d+(?:[.．,·]\d{1,2})?)")
PERMISSIVE_SCALE_RE = re.compile(r"(?<!\d)1\s*[/／]\s*(\d{2,3})(?!\d)")
LOOSE_SCALE_RE = re.compile(r"1\s*[/／]\s*(\d{2,3})(?!\d)")
LOOSE_GRADE_RE = re.compile(
    r"(?<![A-Za-z])(MEGA\s*SIZE|HG\s*TWFM|HG\s*IBO|HGUC|HGCE|HGBF|HGAC|HGFC|HGPO|HGGBM|HGAW|HGBD|HGWFM|MGEX|MGSD|SDCS|PGU|RE\s*/?\s*100|FULL\s*MECHANICS|HG|RG|MG|PG|EG|SD|FM)(?=[\d/／\s\u3400-\u9fff]|$)",
    re.IGNORECASE,
)
LOOSE_GRADE_KEYS = {
    "MEGASIZE": "MEGA",
    "MEGA": "MEGA",
    "HGTWFM": "HG",
    "HGIBO": "HG",
    "HGUC": "HG",
    "HGCE": "HG",
    "HGBF": "HG",
    "HGAC": "HG",
    "HGFC": "HG",
    "HGPO": "HG",
    "HGGBM": "HG", "HGAW": "HG", "HGBD": "HG", "HGWFM": "HG",
    "MGEX": "MG",
    "MGSD": "SD",
    "SDCS": "SD",
    "PGU": "PG",
    "RE/100": "OTHER",
    "RE100": "OTHER",
    "FULLMECHANICS": "OTHER",
    "HG": "HG",
    "RG": "RG",
    "MG": "MG",
    "PG": "PG",
    "EG": "EG",
    "SD": "SD",
    "FM": "OTHER",
}
TRAILING_CODE_RE = re.compile(r"\s*[A-Za-z]{1,5}[- ]?\d{1,4}[A-Za-z]?$")
SERIAL_DIGITS_RE = re.compile(r"(?<![\dA-Za-z.-])\d{3,}(?![\dA-Za-z.-])")


class OcrError(RuntimeError):
    """OCR 调用失败。"""


_RAPID_ENGINE = None
_RAPID_LOCK = threading.Lock()


# ---------------------------------------------------------------- OCR


def decode_output(raw: bytes) -> str:
    if not raw:
        return ""
    for encoding in ("utf-8", locale.getpreferredencoding(False), "mbcs"):
        try:
            return raw.decode(encoding)
        except (UnicodeDecodeError, LookupError):
            continue
    return raw.decode("utf-8", "replace")


def tesseract_language(language: str) -> str:
    """把 Windows OCR 的语言标签转换成 Tesseract 语言包名。"""
    value = (language or "").strip().lower()
    if value.startswith("zh-hans") or value in {"zh-cn", "chi_sim", "zh"}:
        return "chi_sim+eng"
    if value.startswith("zh-hant") or value in {"zh-tw", "chi_tra"}:
        return "chi_tra+eng"
    return value or "chi_sim+eng"


def run_tesseract_ocr(image: Path, language: str) -> dict:
    """跨平台兜底 OCR：Linux 服务端使用 Tesseract（需中文语言包）。"""
    tesseract = shutil.which("tesseract")
    if not tesseract:
        raise OcrError("没有找到 OCR 引擎：请安装 Windows 10/11，或在服务器安装 tesseract 中文语言包。")
    language_arg = tesseract_language(language)
    command = [
        str(tesseract),
        str(image.resolve()),
        "stdout",
        "-l",
        language_arg,
        "--psm",
        "3",
        "tsv",
    ]
    try:
        proc = subprocess.run(command, capture_output=True, timeout=180)
    except subprocess.TimeoutExpired as error:
        raise OcrError("OCR 超时（超过 180 秒）。") from error
    except OSError as error:
        raise OcrError(f"无法启动 Tesseract OCR：{error}") from error

    if proc.returncode != 0:
        detail = decode_output(proc.stderr).strip() or decode_output(proc.stdout).strip()
        last_line = detail.splitlines()[-1] if detail else "未知错误"
        raise OcrError(f"Tesseract OCR 执行失败：{last_line}")

    text = proc.stdout.decode("utf-8", "replace")
    reader = csv.DictReader(text.splitlines(), delimiter="\t")
    grouped: dict[tuple[str, str, str], list[dict]] = {}
    for row in reader:
        word = str(row.get("text") or "").strip()
        if not word:
            continue
        key = (
            str(row.get("block_num") or ""),
            str(row.get("par_num") or ""),
            str(row.get("line_num") or ""),
        )
        try:
            left = float(row.get("left") or 0)
            top = float(row.get("top") or 0)
            width = float(row.get("width") or 0)
            height = float(row.get("height") or 0)
            order = int(row.get("word_num") or 0)
        except (TypeError, ValueError):
            continue
        grouped.setdefault(key, []).append({
            "text": word,
            "x": left,
            "y": top,
            "w": width,
            "h": height,
            "order": order,
        })

    lines = []
    for words in grouped.values():
        words.sort(key=lambda item: item["order"])
        left = min(item["x"] for item in words)
        top = min(item["y"] for item in words)
        right = max(item["x"] + item["w"] for item in words)
        height = max(item["h"] for item in words)
        lines.append({
            "text": join_words([item["text"] for item in words]),
            "words": [item["text"] for item in words],
            "x": round(left, 1),
            "y": round(top, 1),
            "w": round(right - left, 1),
            "h": round(height, 1),
        })
    lines.sort(key=lambda line: (line["y"], line["x"]))
    return {
        "image": str(image),
        "width": 0,
        "height": 0,
        "recognizer": f"tesseract:{language_arg}",
        "lines": lines,
    }


def run_windows_ocr(image: Path, language: str, cache_dir: Path, cache_key: str, powershell: str) -> dict:
    """Windows 10/11 自带 OCR（原有路径）。"""
    cache_dir.mkdir(parents=True, exist_ok=True)
    temp_path = cache_dir / f"{cache_key}.tmp.json"
    command = [
        powershell,
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        str(OCR_SCRIPT),
        "-ImagePath",
        str(image.resolve()),
        "-Language",
        language,
        "-OutFile",
        str(temp_path),
    ]
    try:
        proc = subprocess.run(command, capture_output=True, timeout=180)
    except subprocess.TimeoutExpired as error:
        raise OcrError("OCR 超时（超过 180 秒）。") from error
    except OSError as error:
        raise OcrError(f"无法启动 OCR：{error}") from error

    if proc.returncode != 0 or not temp_path.is_file():
        detail = decode_output(proc.stderr).strip() or decode_output(proc.stdout).strip()
        last_line = detail.splitlines()[-1] if detail else "未知错误"
        raise OcrError(f"OCR 执行失败：{last_line}")

    try:
        return json.loads(temp_path.read_text(encoding="utf-8"))
    finally:
        temp_path.unlink(missing_ok=True)


def _rapidocr_lines(engine, image: Path) -> list[dict]:
    try:
        result, _elapse = engine(str(image.resolve()))
    except Exception as error:  # noqa: BLE001
        raise OcrError(f"RapidOCR 识别失败：{error}") from error
    lines = []
    for item in result or []:
        if not isinstance(item, (list, tuple)) or len(item) < 2:
            continue
        box, text = item[0], str(item[1] or "").strip()
        if not text:
            continue
        try:
            xs = [float(point[0]) for point in box]
            ys = [float(point[1]) for point in box]
        except (TypeError, ValueError, IndexError):
            continue
        if not xs or not ys:
            continue
        left, right = min(xs), max(xs)
        top, bottom = min(ys), max(ys)
        lines.append({
            "text": text,
            "x": round(left, 1),
            "y": round(top, 1),
            "w": round(right - left, 1),
            "h": round(bottom - top, 1),
        })
    lines.sort(key=lambda line: (line["y"], line["x"]))
    return lines


def _rapidocr_quality(lines: list[dict]) -> int:
    text = "".join(str(line.get("text") or "") for line in lines)
    cjk = len(re.findall(r"[\u3400-\u9fff]", text))
    return cjk * 4 + len(text) + len(lines) * 2


def _needs_ocr_enhancement(lines: list[dict]) -> bool:
    """只对识别文字过少或字号过小的截图做二次增强，避免正常图片变慢。"""
    text = "".join(str(line.get("text") or "") for line in lines)
    if not text or len(text) < 60:
        return True
    heights = sorted(float(line.get("h") or 0) for line in lines if line.get("h"))
    if heights:
        median = heights[len(heights) // 2]
        if median < 16 and len(text) < 180:
            return True
    return False


def _enhanced_ocr_image(image: Path) -> Path | None:
    """放大、灰度化并锐化小字截图，返回临时图片路径。"""
    try:
        from PIL import Image, ImageFilter, ImageOps
    except Exception:  # noqa: BLE001 - optional dependency
        return None
    try:
        with Image.open(image) as source:
            work = source.convert("RGB")
            if work.width < 1200:
                work = work.resize((work.width * 2, work.height * 2), Image.Resampling.LANCZOS)
            elif work.width < 1800:
                work = work.resize((int(work.width * 1.5), int(work.height * 1.5)), Image.Resampling.LANCZOS)
            work = ImageOps.autocontrast(work.convert("L"), cutoff=1).convert("RGB")
            work = work.filter(ImageFilter.SHARPEN)
            temp = image.parent / f".ocr-enhanced-{image.stem}.png"
            work.save(temp, format="PNG")
            return temp
    except Exception:  # noqa: BLE001
        return None


def run_rapidocr(image: Path) -> dict:
    """服务端跨平台 OCR：RapidOCR，低质量截图自动二次增强识别。"""
    global _RAPID_ENGINE
    try:
        from rapidocr_onnxruntime import RapidOCR
    except Exception as error:  # noqa: BLE001 - optional dependency
        raise OcrError(f"RapidOCR 不可用：{error}") from error

    with _RAPID_LOCK:
        if _RAPID_ENGINE is None:
            try:
                _RAPID_ENGINE = RapidOCR()
            except Exception as error:  # noqa: BLE001
                raise OcrError(f"RapidOCR 初始化失败：{error}") from error
        lines = _rapidocr_lines(_RAPID_ENGINE, image)
        pipeline = "rapidocr"
        if _needs_ocr_enhancement(lines):
            enhanced = _enhanced_ocr_image(image)
            if enhanced:
                try:
                    enhanced_lines = _rapidocr_lines(_RAPID_ENGINE, enhanced)
                    if _rapidocr_quality(enhanced_lines) > _rapidocr_quality(lines):
                        lines = enhanced_lines
                        pipeline = "rapidocr+enhanced"
                except Exception:  # noqa: BLE001 - keep the original OCR result
                    pass
                finally:
                    enhanced.unlink(missing_ok=True)

    return {
        "image": str(image),
        "width": 0,
        "height": 0,
        "recognizer": "rapidocr",
        "pipeline": pipeline,
        "lines": lines,
    }


def run_ocr(image: Path, cache_dir: Path, language: str, use_cache: bool = True) -> dict:
    stat = image.stat()
    script_stamp = OCR_SCRIPT.stat().st_mtime_ns if OCR_SCRIPT.is_file() else 0
    powershell = shutil.which("powershell.exe") or shutil.which("powershell")
    tesseract = shutil.which("tesseract")
    use_windows = bool(OCR_SCRIPT.is_file() and powershell)
    use_rapid = (not use_windows) and importlib.util.find_spec("rapidocr_onnxruntime") is not None
    if use_windows:
        engine_tag = "windows"
    elif use_rapid:
        engine_tag = f"rapidocr:{OCR_PIPELINE_VERSION}"
    elif tesseract:
        engine_tag = f"tesseract:{tesseract_language(language)}"
    else:
        engine_tag = "none"
    cache_key = hashlib.sha1(
        f"{image.resolve()}|{stat.st_mtime_ns}|{stat.st_size}|{language}|{script_stamp}|{engine_tag}".encode("utf-8")
    ).hexdigest()[:16]
    cache_path = cache_dir / f"{cache_key}.json"
    if use_cache and cache_path.is_file():
        try:
            return json.loads(cache_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass

    if use_windows:
        data = run_windows_ocr(image, language, cache_dir, cache_key, powershell)
    elif use_rapid:
        data = run_rapidocr(image)
    elif tesseract:
        data = run_tesseract_ocr(image, language)
    else:
        raise OcrError("没有找到 OCR 引擎：请安装 Windows 10/11，或在服务器安装 RapidOCR / Tesseract 中文语言包。")

    if use_cache:
        try:
            cache_dir.mkdir(parents=True, exist_ok=True)
            cache_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        except OSError:
            pass
    return data


def join_words(words: list[str]) -> str:
    """把 OCR 的单词片段拼回一行；只在拉丁字母/数字前补空格，避免把中文拆开。"""
    text = ""
    for word in words:
        if not word:
            continue
        if not text:
            text = word
            continue
        if text.endswith(("/", "-")):
            text += word
        elif re.match(r"[A-Za-z0-9]", word):
            text += " " + word
        else:
            text += word
    return text


def normalize_lines(data: dict) -> list[dict]:
    lines = []
    for raw in data.get("lines") or []:
        words = raw.get("words") or []
        text = join_words(words) if words else str(raw.get("text") or "")
        text = km.normalize_text(text)
        if not text:
            continue
        lines.append(
            {
                "text": text,
                "x": float(raw.get("x") or 0),
                "y": float(raw.get("y") or 0),
                "h": float(raw.get("h") or 0),
            }
        )
    lines.sort(key=lambda line: (line["y"], line["x"]))
    return lines


def median_height(lines: list[dict]) -> float:
    heights = sorted(line["h"] for line in lines if line["h"] > 0)
    if not heights:
        return 30.0
    return heights[len(heights) // 2]


def cluster_blocks(lines: list[dict], gap_ratio: float = 0.65) -> list[dict]:
    blocks: list[dict] = []
    for line in lines:
        if blocks:
            last = blocks[-1]
            gap = line["y"] - last["bottom"]
            if gap <= gap_ratio * max(last["height"], line["h"]):
                last["lines"].append(line)
                last["bottom"] = max(last["bottom"], line["y"] + line["h"])
                last["height"] = max(last["height"], line["h"])
                continue
        blocks.append(
            {
                "lines": [line],
                "top": line["y"],
                "bottom": line["y"] + line["h"],
                "height": line["h"],
            }
        )
    for block in blocks:
        block["text"] = " ".join(line["text"] for line in block["lines"])
    return blocks


def normalize_number_spacing(text: str) -> str:
    """把 OCR 拆开的数字小数（「69． 7」「30· 00」）还原成「69.7」。"""
    value = re.sub(r"(\d)\s*([.．,·])\s*(\d)", r"\1\2\3", text)
    return value.replace("．", ".").replace("，", ".").replace("·", ".")


def is_price_line(text: str) -> bool:
    return bool(re.fullmatch(r"[¥￥\s\d.,．，×xX℃°]+", text or ""))


def block_price(text: str) -> float | None:
    match = PRICE_RE.search(normalize_number_spacing(text))
    if not match:
        return None
    number = re.search(r"\d+(?:\.\d{1,2})?", match.group(0))
    if not number:
        return None
    try:
        value = float(number.group(0))
    except ValueError:
        return None
    if 0 < value < 1_000_000:
        return round(value, 2)
    return None


def paid_price(lines: list[dict]) -> float | None:
    for line in lines:
        match = PAID_RE.search(normalize_number_spacing(line["text"]))
        if match:
            try:
                value = float(match.group(1))
            except ValueError:
                continue
            if 0 < value < 1_000_000:
                return round(value, 2)
    return None


def candidate_cutoff(lines: list[dict], height: float) -> float | None:
    """订单卡片底部之后通常是「猜你喜欢」推荐位，用它的位置裁掉误识别的推荐商品。"""
    paid = [
        line["y"]
        for line in lines
        if "实付" in line["text"] or "合计" in line["text"] or "实付款" in line["text"]
    ]
    markers = [
        line["y"]
        for line in lines
        if any(
            word in line["text"]
            for word in ("猜你喜欢", "为你推荐", "推荐商品", "相似商品", "看了又看", "可能还喜欢")
        )
    ]
    if markers:
        return min(markers) - 0.5 * height
    return max(paid) + 2 * height if paid else None


def is_ui_noise(text: str) -> bool:
    return any(word in text for word in UI_NOISE)


def product_score(text: str) -> int:
    text = km.normalize_text(text)
    if ACCESSORY_WORDS.search(text):
        return 0
    cjk = len(CJK_RE.findall(text))
    hits = sum(3 for word in ("万代", "BANDAI", "高达", "GUNDAM", "模型", "拼装") if word in text.upper())
    grade = bool(km.title_grade(text))
    scale = bool(km.title_scale(text))
    codes = km.model_codes(text)
    alias = any(cn.casefold() in text.casefold() or en.casefold() in text.casefold()
                for cn, en in ALIASES if len(en) > 2)
    if grade and (codes or alias or "GUNDAM" in text.upper()):
        return 12 + hits + cjk
    if codes and (hits or alias or scale):
        return 12 + cjk
    if cjk < 3 or (not hits and not grade):
        return 0
    return cjk + hits + (4 if grade else 0) + (2 if scale else 0)


def extract_grade(text: str) -> tuple[str, str]:
    for pattern, key in GRADE_PATTERNS:
        match = pattern.search(text)
        if match:
            return key, text[: match.start()] + " " + text[match.end():]
    loose = LOOSE_GRADE_RE.search(text)
    if loose:
        token = re.sub(r"\s+", "", loose.group(1)).upper()
        return LOOSE_GRADE_KEYS.get(token, "OTHER"), text[: loose.start()] + " " + text[loose.end():]
    return "", text


def extract_scale(text: str) -> tuple[str, str]:
    match = SCALE_RE.search(text)
    if match:
        return f"1/{match.group(1)}", text[: match.start()] + " " + text[match.end():]
    match = PERMISSIVE_SCALE_RE.search(text)
    if match:
        return f"1/{match.group(1)}", text[: match.start()] + " " + text[match.end():]
    match = LOOSE_SCALE_RE.search(text)
    if match:
        return f"1/{match.group(1)}", text[: match.start()] + " " + text[match.end():]
    return "", text


def close_unbalanced_brackets(text: str) -> str:
    """保留未闭合括号内的型号和版本，避免把改修型误作普通版。"""
    for left, right in (("（", "）"), ("(", ")"), ("[", "]"), ("【", "】"), ("《", "》")):
        if text.count(left) > text.count(right):
            text += right
    return text.strip(" -_—–·•,，、;；:：/|")


def looks_bundled(text: str, name: str) -> bool:
    """标题里出现多个级别词或斜杠，通常表示一条链接里有多台机体。"""
    grade_hits = len(km.grade_tokens(text))
    if grade_hits >= 2:
        return True
    return "/" in name and len(CJK_RE.findall(name)) >= 6


def clean_title(text: str) -> dict:
    """把商品标题清成机体名，并拆出级别、比例。"""
    value = normalize_number_spacing(km.normalize_text(text))
    token = km.title_grade(value)
    value = PRICE_RE.sub(" ", value)
    value = re.sub(r"[℃°]\s*C?", " ", value)
    # Strip only independent quantities, never the X in RX782 or ZGMF-X20A.
    value = re.sub(r"(?:×|(?<![A-Za-z0-9-])[xX])\s*\d+(?![A-Za-z0-9])", " ", value)
    value = re.sub(r"共\s*\d+\s*件", " ", value)
    for char in "〖〗【】「」『』":
        value = value.replace(char, "")

    # 截图里商品图上的角标/数量会在所有标签清理后再统一去掉，
    # 避免先把「43」拆成「3」。
    for brand in ("万代", "BANDAI"):
        index = value.find(brand)
        if 0 < index <= 6 and not km.title_grade(value[:index]) and not km.model_codes(value[:index]):
            value = value[index:]
            break

    grade = ""
    while True:
        found, value = extract_grade(value)
        if not found:
            break
        grade = grade or found
    scale, value = extract_scale(value)
    if token in {"FM", "FULL MECHANICS", "RE/100", "RE100"} and not scale:
        scale = "1/100"

    value = SERIAL_DIGITS_RE.sub(" ", value)
    value = re.sub(r"\s+\d\s*$", " ", value)
    for word in sorted(TITLE_NOISE, key=len, reverse=True):
        value = re.sub(re.escape(word), " ", value, flags=re.IGNORECASE)

    value = re.sub(r"(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])", "", value)
    value = re.sub(r"\s+", " ", value).strip()
    leading_number = re.match(r"^\s*(\d{1,4})\s*(?=[\u4e00-\u9fff])", value)
    if leading_number and leading_number.group(1) not in {"00", "01", "02", "03", "08", "09", "78", "88"}:
        value = value[leading_number.end():]
    value = close_unbalanced_brackets(value)
    if km.variants(token) & km.GRADE_VARIANTS and value:
        value = f"{token} {value}"
    return {"name": value, "grade": grade, "scale": scale}


def format_ocr_name(name: str, grade: str) -> str:
    """OCR 预览名称统一为「级别 + 名字」，级别仍是独立字段。"""
    value = str(name or "").strip()
    grade = str(grade or "").strip().upper()
    if not value or grade not in GRADE_KEYS or grade == "OTHER" or km.title_grade(value) in {"MGEX", "MGSD", "PGU"}:
        return value[:60]
    match = re.match(rf"^{re.escape(grade)}(?=\s+|[\u4e00-\u9fff])", value, re.IGNORECASE)
    if match:
        rest = value[match.end():].strip()
        return f"{grade} {rest}"[:60] if rest else value[:60]
    return f"{grade} {value}"[:60]


def lookup_candidates(name: str) -> list[str]:
    """给 OCR 出来的（可能带杂词的）名称生成由准到宽的候选查询。"""
    candidates: list[str] = []
    seen: set[str] = set()

    def add(value: str) -> None:
        value = (value or "").strip(" -_—–·•,，。、;；:：/|")
        if len(value) < 2:
            return
        key = norm_key(value)
        if not key or key in seen:
            return
        seen.add(key)
        candidates.append(value)

    add(name)

    stripped = TRAILING_CODE_RE.sub("", name).strip()
    if stripped != name and CJK_RE.search(stripped):
        add(stripped)

    for chinese, _english in ALIASES:
        if len(chinese) < 2 or not CJK_RE.search(chinese):
            continue
        index = name.find(chinese)
        if index < 0:
            continue
        end = index + len(chinese)
        for left in (2, 1, 0):
            add(name[max(0, index - left) : end])
        for right in (1, 2):
            if end + right <= len(name):
                add(name[max(0, index - 2) : end + right])

    trimmed = name
    for word in ("高达创制", "高达创战", "创战者", "创形者", "机动战士"):
        trimmed = trimmed.replace(word, "")
    if trimmed != name:
        add(trimmed)

    for length in range(min(len(name), 9), 2, -1):
        if length < len(name):
            add(name[:length])
    return candidates


def cjk_overlap(left: str, right: str, size: int = 3) -> bool:
    if len(left) < size or len(right) < size:
        return False
    for index in range(len(left) - size + 1):
        chunk = left[index : index + size]
        if CJK_RE.search(chunk) and chunk in right:
            return True
    return False


def result_score(result: dict, input_name: str) -> int:
    """给一次查询结果打分：优先官方站、中文名，以及和截图标题重合度高的结果。"""
    if result.get("status") != "matched":
        return -1
    score = 0
    if result.get("name"):
        score += 3
    if result.get("series"):
        score += 2
    if result.get("image"):
        score += 1
    if result.get("source") == "Bandai Hobby China":
        score += 2

    official = strip_official_prefix(result.get("name") or "")
    if official and input_name:
        official_has_cjk = bool(CJK_RE.search(official))
        input_has_cjk = bool(CJK_RE.search(input_name))
        if official_has_cjk and input_has_cjk:
            if cjk_overlap(official, input_name, 3):
                score += 3
            elif cjk_overlap(official, input_name, 2):
                score += 1
        elif not official_has_cjk and input_has_cjk:
            # 截图标题是中文、结果却是英文名：通常不是最合适的匹配。
            score -= 2
    return score


def merged_name_candidates(service: CatalogService, name: str) -> list[str]:
    """Only expand a miss. Never send complete order lines to a suggestion service."""
    base = lookup_candidates(name)
    if not base:
        return []
    try:
        web = service.web_name_suggestions(name)
    except Exception:
        web = []
    return list(dict.fromkeys([*base[1:3], *web, *base[3:]]))[:8]


def lookup_name(
    service: CatalogService,
    candidates: list[str],
    grade: str,
    scale: str,
    input_name: str,
    max_tries: int = 6,
) -> tuple[int, str, dict] | None:
    best: tuple[int, str, dict] | None = None
    tries = 0
    for candidate in candidates:
        if tries >= max_tries:
            break
        tries += 1
        try:
            result = service.lookup({"name": candidate, "grade": grade, "scale": scale})
        except Exception:
            continue
        if result.get("status") != "matched":
            continue
        # A shorter search term must not silently erase a version, grade or code.
        if grade and grade != "OTHER" and result.get("grade") not in (None, "", grade):
            continue
        if scale and result.get("scale") and result["scale"] != scale:
            continue
        exact_local = result.get("local") and candidate == input_name
        if not exact_local and not names_compatible(input_name, result.get("name") or ""):
            continue
        score = result_score(result, input_name)
        if best is None or score > best[0]:
            best = (score, candidate, result)
        if result.get("image") or score >= 9:
            break
    return best


def _name_cjk_core(value: str) -> str:
    return "".join(CJK_RE.findall(norm_key(value)))


def _name_codes(value: str) -> set[str]:
    return km.model_codes(value)


def _name_core_extension(input_core: str, result_core: str) -> bool:
    """Allow a CJK color/version suffix such as 「联邦军配色」."""
    if not input_core or not result_core or not result_core.startswith(input_core):
        return False
    suffix = result_core[len(input_core):]
    return bool(suffix) and not re.search(r"[a-z0-9]", suffix, re.IGNORECASE)


def official_name_preferred(input_name: str, official_title: str) -> bool:
    """判断官方/资料库名称是否可以作为 OCR 名称的规范写法。

    订单标题经常把型号、英文名和中文名重复拼接在一起，例如
    ``RMS-106Hi-ZackRMS-高扎古``；只要中文核心名一致、型号不冲突，
    就可以安全地改用官方短名称。反过来，输入「自由高达」而官方返回
    「强袭自由高达」时中文核心名不同，应保留用户输入，避免改错机体。
    """
    input_key = norm_key(input_name)
    official_key = norm_key(official_title)
    if not input_key or not official_key:
        return False
    if input_key == official_key:
        return True
    input_core = _name_cjk_core(input_name)
    official_core = _name_cjk_core(official_title)
    if not input_core or not official_core:
        return False
    if input_core != official_core and not _name_core_extension(input_core, official_core):
        if input_core.startswith(official_core):
            suffix = input_core[len(official_core):]
            if suffix.casefold() not in {"巴比隆", "papillon"}:
                return False
        else:
            return False
    input_codes = _name_codes(input_name)
    official_codes = _name_codes(official_title)
    if input_codes and official_codes and not (input_codes & official_codes):
        return False
    return True


def names_compatible(input_name: str, result_name: str) -> bool:
    return bool(km.identity_score(input_name, result_name, ALIASES))


def _product_blocks(lines: list[dict]) -> list[list[dict]]:
    """Treat badges and prices as separate spans, not as reasons to discard a whole title."""
    groups = []
    for block in cluster_blocks(lines):
        group = []
        for line in block["lines"]:
            text = re.sub(r"百亿(?:补贴|外贴|孙贴)|品牌|免运费|包邮|已售\s*\d+\+?", " ", line["text"]).strip()
            if not text or is_ui_noise(text):
                continue
            if km.title_grade(text) and product_score(text) >= 10 and any(
                    km.title_grade(prev["text"]) and product_score(prev["text"]) >= 10 for prev in group):
                groups.append(group)
                group = []
            group.append({**line, "text": text})
        if group:
            groups.append(group)
    return groups


def image_candidates(data: dict) -> list[dict]:
    """从一张截图的 OCR 结果里找出商品标题块。"""
    lines = normalize_lines(data)
    if not lines:
        return []
    height = median_height(lines)
    cutoff = candidate_cutoff(lines, height)
    if cutoff is not None:
        lines = [line for line in lines if line["y"] <= cutoff]
    found: list[dict] = []
    seen = set()
    for group in _product_blocks(lines):
        text = " ".join(line["text"] for line in group if not is_price_line(line["text"])).strip()
        if not text:
            continue
        score = product_score(text)
        if score < 10:
            continue
        parsed = clean_title(text)
        key = (norm_key(parsed["name"]), parsed["grade"], parsed["scale"])
        if not key[0] or key[0] in {"高达", "gundam", "gunpla"} or key in seen:
            continue
        seen.add(key)
        parsed["block"] = text
        parsed["score"] = score
        parsed["price"] = block_price(" ".join(line["text"] for line in group))
        found.append(parsed)
    return found


# ---------------------------------------------------------------- 结果组装


def scan_ocr_data(
    service: CatalogService,
    data: dict,
    *,
    status: str = "backlog",
    name_mode: str = "auto",
    note_source: bool = False,
    offline: bool = False,
) -> list[dict]:
    """把一张截图的 OCR 结果整理成可直接写入档案的条目。"""
    lines = normalize_lines(data)
    candidates = image_candidates(data)
    if not candidates:
        return []

    single = len(candidates) == 1
    total_paid = paid_price(lines)
    args = SimpleNamespace(name_mode=name_mode, status=status, note_source=note_source)
    entries: list[dict] = []

    def resolve(candidate: dict) -> tuple[int, str, dict] | None:
        name, grade, scale = (candidate[k] for k in ("name", "grade", "scale"))
        if looks_bundled(candidate["block"], name):
            return None
        if offline:
            result = service.lookup({"name": name, "grade": grade, "scale": scale, "offline": True})
            return (result_score(result, name), name, result) if result.get("status") == "matched" else None
        # Direct/local hits need neither web suggestions nor extra round trips.
        direct = lookup_name(service, [name], grade, scale, name)
        if direct:
            return direct
        expanded = [q for q in merged_name_candidates(service, name) if names_compatible(name, q)]
        return lookup_name(service, expanded, grade, scale, name, max_tries=1)

    if offline or len(candidates) == 1:
        bests = [resolve(candidate) for candidate in candidates]
    else:
        with ThreadPoolExecutor(max_workers=min(4, len(candidates))) as pool:
            bests = list(pool.map(resolve, candidates))

    for candidate, best in zip(candidates, bests):
        name = candidate["name"]
        grade = candidate["grade"] or ""
        scale = candidate["scale"] or ""

        result = best[2] if best else {}
        kit, meta = build_kit({"name": name, "grade": grade, "scale": scale}, result, args, service)

        if name_mode == "auto" and result.get("local"):
            # Explicit bilingual aliases have been verified against packaged box art.
            if not km.model_codes(name) or km.model_codes(name) == km.model_codes(meta["official"]):
                kit["name"] = meta["official"] or name
                if meta["notes"].startswith("官方名称差异较大"):
                    meta["notes"] = "；".join(meta["notes"].split("；")[1:])
        elif name_mode == "auto" and meta["official"]:
            official = strip_official_prefix(meta["official"])
            official_name = official[:60]
            if official_name_preferred(kit["name"], official) and norm_key(official_name) != norm_key(kit["name"]):
                kit["name"] = official_name
                meta["notes"] = trim_note(meta["notes"], "按官方名称规范")

        if name_mode == "auto" and (
            km.model_codes(name) - km.model_codes(kit["name"]) or km.variants(name) - km.variants(kit["name"])
        ):
            kit["name"] = name
        bundled = looks_bundled(candidate["block"], kit["name"])
        if bundled:
            meta["notes"] = trim_note(meta["notes"], "标题疑似包含多台机体，请核对")
        if best and best[1] != name:
            meta["notes"] = trim_note(meta["notes"], f"按候选「{best[1]}」匹配")
        kit["name"] = format_ocr_name(kit["name"], kit["grade"])

        price = None
        if single and total_paid is not None:
            price = total_paid
        elif candidate.get("price"):
            price = candidate["price"]
        if price is not None:
            kit["price"] = price

        entries.append(
            {
                "kit": kit,
                "meta": meta,
                "price": price,
                "raw": candidate["block"],
                "candidate": name,
                "matched": bool(best),
                "coverTitle": result.get("coverTitle") or meta["official"],
                "suggestedImage": result.get("suggestedImage", ""),
                "needsReview": bundled or not best or bool(result.get("reviewCover")) or not kit["image"],
                "matched_name": best[1] if best else "",
            }
        )
    return entries


def scan_image_bytes(
    payload: bytes,
    suffix: str,
    cache_dir: Path,
    language: str = DEFAULT_LANGUAGE,
    refresh: bool = False,
) -> dict:
    """服务端用：按图片内容哈希缓存 OCR 结果，返回 OCR 数据。refresh=True 时强制重新识别。"""
    digest = hashlib.sha256(payload + OCR_PIPELINE_VERSION.encode("utf-8")).hexdigest()[:16]
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_path = cache_dir / f"upload-{digest}.json"
    if not refresh and cache_path.is_file():
        try:
            return json.loads(cache_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass

    suffix = suffix if re.fullmatch(r"\.[A-Za-z0-9]{2,5}", suffix) else ".png"
    temp_path = cache_dir / f"upload-{digest}{suffix}"
    temp_path.write_bytes(payload)
    try:
        data = run_ocr(temp_path, cache_dir, language, use_cache=False)
    finally:
        temp_path.unlink(missing_ok=True)

    try:
        cache_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    except OSError:
        pass
    return data


# ---------------------------------------------------------------- 输出


def write_report(path: Path, rows: list[list[str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(
            [
                "截图",
                "状态",
                "录入名称",
                "级别",
                "比例",
                "作品出处",
                "封面",
                "价格",
                "官方名称",
                "来源",
                "备注",
                "OCR原文",
            ]
        )
        writer.writerows(rows)


def collect_images(targets: list[str]) -> list[Path]:
    images: list[Path] = []
    for target in targets:
        path = Path(target).expanduser()
        if path.is_dir():
            for child in sorted(path.iterdir()):
                if child.is_file() and child.suffix.lower() in IMAGE_SUFFIXES:
                    images.append(child)
        elif path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES:
            images.append(path)
        else:
            print(f"跳过（不是图片或目录）：{path}")
    unique: list[Path] = []
    seen = set()
    for image in images:
        key = str(image.resolve()).lower()
        if key not in seen:
            seen.add(key)
            unique.append(image)
    return unique


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="从订单截图批量自动录入高达模型信息，生成可导入网站的 JSON 备份。",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "示例：\n"
            "  python ocr_import.py 订单截图/\n"
            "  python ocr_import.py 订单1.png 订单2.png --merge-from gunpla-archive-2026-12-03.json\n"
            "  python ocr_import.py 订单截图/ --dry-run\n"
        ),
    )
    parser.add_argument("targets", nargs="+", help="订单截图文件或截图所在文件夹")
    parser.add_argument("--out", help="输出的 JSON 备份路径（默认自动生成时间戳文件名）")
    parser.add_argument("--report", help="识别报告 CSV 路径（默认与 JSON 同名）")
    parser.add_argument(
        "--merge-from",
        help="合并已有的档案备份（网站导出的 JSON 或 data/archive.json），避免导入时丢记录",
    )
    parser.add_argument("--no-merge", action="store_true", help="不自动合并现有档案，只输出本次新增")
    parser.add_argument("--status", default="backlog", choices=sorted(STATUS_KEYS), help="新档案的制作状态（默认 backlog）")
    parser.add_argument(
        "--name-mode",
        default="auto",
        choices=("auto", "input", "official"),
        help="名称策略：auto 自动补全（默认）、input 保留识别名、official 用官方名",
    )
    parser.add_argument("--offline", action="store_true", help="只查内置资料库，不联网")
    parser.add_argument("--allow-duplicate", action="store_true", help="重复机体也照常写入")
    parser.add_argument("--limit", type=int, help="只处理前 N 张截图（调试用）")
    parser.add_argument("--dry-run", action="store_true", help="只显示识别结果，不写 JSON")
    parser.add_argument("--note-source", action="store_true", help="把资料源写入档案备注")
    parser.add_argument("--language", default=DEFAULT_LANGUAGE, help=f"OCR 语言（默认 {DEFAULT_LANGUAGE}）")
    parser.add_argument("--no-cache", action="store_true", help="忽略 OCR 缓存，重新识别")
    parser.add_argument("--dump-text", action="store_true", help="打印每张截图的 OCR 文本，便于排查")
    parser.add_argument("--data-dir", help="catalog 缓存目录（默认项目下的 data/）")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

    args = parse_args(argv)
    images = collect_images(args.targets)
    if not images:
        print("没有找到可识别的截图（支持 png / jpg / bmp / webp / tif）。")
        return 2

    data_dir = Path(args.data_dir).expanduser() if args.data_dir else ROOT / "data"
    cache_dir = data_dir / "ocr-cache"
    try:
        service = CatalogService(ROOT, data_dir)
    except Exception as error:  # pragma: no cover - 环境问题
        print(f"初始化资料库失败：{error}")
        return 1

    print(f"共 {len(images)} 张截图待识别（OCR 语言 {args.language}）")

    merge_path: Path | None = None
    if args.merge_from:
        merge_path = Path(args.merge_from).expanduser()
        if not merge_path.is_file():
            print(f"找不到要合并的备份：{merge_path}")
            return 2
    elif not args.no_merge:
        merge_path = find_merge_source(ROOT)

    existing: list[dict] = []
    if merge_path is not None:
        try:
            existing = load_kits(merge_path)
        except (OSError, ValueError, json.JSONDecodeError) as error:
            print(f"读取合并备份失败：{error}")
            return 2

    seen = {kit_key(kit) for kit in existing}
    used_ids = {str(kit.get("id") or "") for kit in existing}
    merged: list[dict] = list(existing)
    rows: list[list[str]] = []
    added = duplicates = unmatched = 0
    failed_images = 0

    for index, image in enumerate(images, 1):
        if args.limit and index > args.limit:
            break
        print(f"[{index}/{len(images)}] {image.name}")
        try:
            data = run_ocr(image, cache_dir, args.language, use_cache=not args.no_cache)
        except OcrError as error:
            failed_images += 1
            rows.append([image.name, "跳过", "", "", "", "", "", "", "", "", str(error), ""])
            print(f"  OCR 失败：{error}")
            continue

        if args.dump_text:
            for line in normalize_lines(data):
                print(f"    y={line['y']:7.1f} | {line['text']}")

        candidates = image_candidates(data)
        if not candidates:
            rows.append([image.name, "跳过", "", "", "", "", "", "", "", "", "没有识别出商品标题", ""])
            print("  没有识别出商品标题")
            continue

        try:
            recognized = scan_ocr_data(
                service,
                data,
                status=args.status,
                name_mode=args.name_mode,
                note_source=args.note_source,
                offline=args.offline,
            )
        except KeyboardInterrupt:
            print("\n已取消。")
            return 130

        for entry in recognized:
            kit = entry["kit"]
            meta = entry["meta"]
            price = entry["price"]
            name = entry["candidate"]

            if entry["matched"]:
                state = "已识别"
            else:
                state = "未匹配"
                unmatched += 1
                meta["notes"] = trim_note(meta["notes"], "资料库未匹配，作品留空")

            key = kit_key(kit)
            if key in seen and not args.allow_duplicate:
                duplicates += 1
                rows.append(
                    [
                        image.name,
                        "重复跳过",
                        kit["name"],
                        kit["grade"],
                        kit["scale"],
                        kit["series"],
                        kit["image"],
                        format_price(price),
                        meta["official"],
                        meta["source"],
                        meta["notes"],
                        entry["raw"],
                    ]
                )
                print(f"  重复跳过 | {kit['name']}")
                continue

            seen.add(key)
            base_id = kit["id"]
            suffix = 2
            while kit["id"] in used_ids:
                kit["id"] = f"{base_id}-{suffix}"
                suffix += 1
            used_ids.add(kit["id"])
            merged.append(kit)
            added += 1
            rows.append(
                [
                    image.name,
                    state,
                    kit["name"],
                    kit["grade"],
                    kit["scale"],
                    kit["series"],
                    kit["image"],
                    format_price(price),
                    meta["official"],
                    meta["source"],
                    meta["notes"],
                    entry["raw"],
                ]
            )
            series_label = kit["series"] or "出处待补"
            price_label = f" ¥{price:g}" if price is not None else ""
            print(
                f"  {state} | {kit['grade']:<4} {kit['scale']:<6} | {kit['name']} | "
                f"{series_label}{price_label}"
            )

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    out_path = Path(args.out).expanduser() if args.out else ROOT / f"gunpla-ocr-import-{stamp}.json"
    report_path = Path(args.report).expanduser() if args.report else out_path.with_suffix(".csv")

    if args.dry_run:
        print("\n--dry-run：未写入 JSON 备份。")
    else:
        payload = {
            "app": "MODEL ARCHIVE",
            "version": 1,
            "exportedAt": now_iso(),
            "generatedBy": "ocr_import.py",
            "kits": merged,
        }
        write_json_atomic(out_path, payload)

    write_report(report_path, rows)

    print()
    print(
        f"结果：新增 {added} 台，重复跳过 {duplicates} 台，未匹配 {unmatched} 台，"
        f"OCR 失败 {failed_images} 张（新档案状态：{STATUS_LABELS[args.status]}）"
    )
    if merge_path is not None:
        print(f"已合并：{merge_path}（现有 {len(existing)} 台 → 输出 {len(merged)} 台）")
    else:
        print("未找到现有档案备份：输出的 JSON 只包含本次新增记录。")
    if not args.dry_run:
        print(f"备份文件：{out_path}")
        if merge_path is None:
            print("注意：网站「导入」会替换当前账户的全部档案，导入前请先导出一份现有备份。")
    print(f"识别报告：{report_path}")
    return 0


def trim_note(existing: str, extra: str) -> str:
    parts = [part for part in (existing, extra) if part]
    return "；".join(parts)


def format_price(value: float | None) -> str:
    return "" if value is None else f"{value:g}"


if __name__ == "__main__":
    sys.exit(main())
