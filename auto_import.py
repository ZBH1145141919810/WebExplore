#!/usr/bin/env python3
"""批量自动录入高达模型信息：名称 / 级别 / 比例 / 作品出处 / 官方盒绘。

把待录入的机体写进文本文件，每行一台，级别和比例可写可不写：

    HG 1/144 扎古II F2（吉翁军样式）
    RG 独角兽高达
    海兹尔2号机
    MG 1/100 沙扎比 Ver.Ka

然后运行：

    python auto_import.py models.txt

脚本复用 catalog.py 的内置资料库与联网查询（万代官方站 → Gunpla Hangar → 78dm），
补全级别、比例、作品出处和盒绘，生成可直接用网站「导入」按钮载入的 JSON 备份。

注意：网站的「导入」会替换当前账户的全部档案，所以脚本默认会把已有档案一起合并进
输出文件；也可以用 --merge-from 指定自己导出的备份。

识别不到的行仍会照常写入（作品留空），并在报告的「备注」列注明，方便手工补录。
"""

from __future__ import annotations

import argparse
import csv
import difflib
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

import kit_match as km
from catalog import CatalogService  # noqa: E402

GRADE_KEYS = {"HG", "RG", "MG", "PG", "MEGA", "EG", "SD", "OTHER"}
STATUS_KEYS = {"completed", "building", "backlog", "wishlist"}
STATUS_LABELS = {
    "completed": "已完成",
    "building": "制作中",
    "backlog": "待开工",
    "wishlist": "愿望清单",
}
DEFAULT_SCALE = {
    "HG": "1/144",
    "RG": "1/144",
    "MG": "1/100",
    "PG": "1/60",
    "MEGA": "1/48",
    "EG": "1/144",
    "SD": "无比例",
    "OTHER": "",
}

SCALE_RE = re.compile(r"(?<!\d)1\s*[/／]\s*(\d{2,3})(?!\d)")
NO_SCALE_RE = re.compile(r"(?:无|無|没有|沒有)\s*比例|no\s*scale", re.IGNORECASE)
CJK_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]")
PRICE_RE = re.compile(r"[￥¥]\s*\d+(?:\.\d+)?\s*(?:元|块)?")
SEPARATORS = " \t-_—–·•,，、;；:：/／|\\\"“”'‘’"

# 顺序重要：长前缀必须排在短前缀前面（HGUC 先于 HG，MGEX 先于 MG）。
GRADE_TOKENS = [
    (r"MEGA\s*SIZE", "MEGA"),
    (r"MEGA", "MEGA"),
    (r"HG\s*TWFM", "HG"),
    (r"HG\s*IBO", "HG"),
    (r"HGUC", "HG"),
    (r"HGCE", "HG"),
    (r"HGBF", "HG"),
    (r"HGAC", "HG"),
    (r"HGFC", "HG"),
    (r"HGPO", "HG"),
    (r"HG(?:GBM|AW|BD|WFM|AGE)", "HG"),
    (r"MGEX", "MG"),
    (r"MGSD", "SD"),
    (r"SDCS", "SD"),
    (r"PGU", "PG"),
    (r"RE\s*/?\s*100", "OTHER"),
    (r"FULL\s*MECHANICS", "OTHER"),
    (r"HG", "HG"),
    (r"RG", "RG"),
    (r"MG", "MG"),
    (r"PG", "PG"),
    (r"EG", "EG"),
    (r"SD", "SD"),
    (r"FM", "OTHER"),
]
GRADE_PATTERNS = [
    (re.compile(rf"(?<![A-Za-z0-9])(?:{token})(?![A-Za-z0-9])", re.IGNORECASE), key)
    for token, key in GRADE_TOKENS
]

OFFICIAL_PREFIXES = [
    "MEGA SIZE",
    "MEGA",
    "HGTWFM",
    "HGIBO",
    "HGUC",
    "HGCE",
    "HGBF",
    "HGAC",
    "HGFC",
    "HGPO",
    "MGEX",
    "MGSD",
    "SDCS",
    "PGU",
    "RE/100",
    "RE100",
    "FULL MECHANICS",
    "BANDAI",
    "万代",
    "HG",
    "RG",
    "MG",
    "PG",
    "EG",
    "SD",
    "FM",
]

NOISE_PREFIX = re.compile(r"^(?:万代|BANDAI|バンダイ|正版|现货|包邮|特价|国产)\s*", re.IGNORECASE)
NOISE_SUFFIX = re.compile(r"\s*(?:万代|BANDAI|正版|现货|包邮|特价|国产)$", re.IGNORECASE)
NOISE_WORDS = r"万代|BANDAI|バンダイ|正版|现货|包邮|特价|国产|日版|台版|代理版|模型店"
BRACKET_NOISE = re.compile(rf"[【\[（(]\s*(?:{NOISE_WORDS})\s*[】\]）)]", re.IGNORECASE)


def configure_console() -> None:
    """让 Windows 控制台尽量正确显示中文。"""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def norm_key(value: object) -> str:
    """用于去重和名称比对的宽松归一化：去空格、标点、大小写。"""
    text = str(value or "").strip().casefold()
    return re.sub(r"[\s\-_·•,，。;；:：/／|（）()\[\]【】<>《》\"'’“”]", "", text)


def clean_input_name(text: str) -> str:
    value = PRICE_RE.sub(" ", text)
    value = BRACKET_NOISE.sub(" ", value)
    value = re.sub(r"\s+", " ", value).strip(SEPARATORS)
    value = NOISE_PREFIX.sub("", value)
    value = NOISE_SUFFIX.sub("", value)
    value = re.sub(r"\s+", " ", value).strip(SEPARATORS)
    return value


def implied_scale(grade: str, token: str) -> str:
    compact = re.sub(r"\s+", "", token).upper()
    if compact in {"RE/100", "RE100", "FM", "FULLMECHANICS"}:
        return "1/100"
    return DEFAULT_SCALE.get(grade, "")


def parse_line(raw: str) -> dict:
    """从一行文本里拆出级别、比例和机体名。"""
    text = km.normalize_text(raw)
    grade = ""
    token = ""
    for pattern, key in GRADE_PATTERNS:
        match = pattern.search(text)
        if match:
            grade, token = key, match.group(0)
            text = f"{text[: match.start()]} {text[match.end():]}"
            break

    scale = ""
    match = SCALE_RE.search(text)
    if match:
        scale = f"1/{match.group(1)}"
        text = f"{text[: match.start()]} {text[match.end():]}"
    elif NO_SCALE_RE.search(text):
        scale = "无比例"
        text = NO_SCALE_RE.sub(" ", text)
    else:
        scale = implied_scale(grade, token)

    name = clean_input_name(text)
    if token and km.variants(token) & km.GRADE_VARIANTS and name:
        name = f"{token.upper()} {name}"
    return {"name": name, "grade": grade, "scale": scale}


def strip_official_prefix(title: str) -> str:
    """把官方标题前面的 HGUC / 1/144 / BANDAI 等前缀去掉，只留机体名。"""
    value = str(title or "").strip()
    for _ in range(3):
        before = value
        value = re.sub(r"^1\s*/\s*\d{2,3}\s*", "", value)
        for token in OFFICIAL_PREFIXES:
            value = re.sub(
                rf"^{re.escape(token)}(?![A-Za-z0-9])[\s\-–—:：]*",
                "",
                value,
                flags=re.IGNORECASE,
            )
        value = value.strip(" -–—_·•/|")
        if value == before:
            break
    return value.strip()


def choose_name(input_name: str, official_title: str, mode: str) -> tuple[str, str]:
    """决定最终写入档案的名称，返回 (名称, 备注)。"""
    official = strip_official_prefix(official_title)
    if not official:
        return input_name, ""
    if mode == "input":
        return input_name, ""
    if mode == "official":
        return official, "按官方名称" if norm_key(official) != norm_key(input_name) else ""
    if norm_key(official) == norm_key(input_name):
        return input_name, ""
    if CJK_RE.search(input_name) and not CJK_RE.search(official):
        return input_name, "官方名称为英文，保留中文名"

    left, right = norm_key(input_name), norm_key(official)
    if right.startswith(left) and len(right) > len(left):
        suffix = right[len(left):]
        # 后缀里出现新的型号（Mk-II、F2、改修型之外的字母数字）时不要擅自改名。
        if re.search(r"[a-z0-9]", suffix):
            return input_name, f"官方名称含其他型号，保留输入（官方：{official[:24]}）"
        return official, "补全官方名称"
    ratio = difflib.SequenceMatcher(None, left, right).ratio()
    if ratio < 0.5:
        return input_name, f"官方名称差异较大，保留输入（官方：{official[:24]}）"
    return input_name, ""


def lookup_items(service: CatalogService, items: list[dict], offline: bool) -> list[dict]:
    """按 20 条一批查询；离线模式只匹配内置资料库。"""
    results: list[dict] = []
    total = len(items)
    for start in range(0, total, 20):
        chunk = items[start : start + 20]
        if offline:
            chunk_results = []
            for item in chunk:
                try:
                    found = service.lookup({**item, "offline": True})
                except Exception:
                    found = None
                chunk_results.append(found or {"status": "not_found"})
        else:
            payload = [
                {"name": item["name"], "grade": item["grade"], "scale": item["scale"]}
                for item in chunk
            ]
            chunk_results = service.lookup_many(payload)
        results.extend(chunk_results)
        done = min(start + 20, total)
        print(f"  查询进度 {done}/{total}", flush=True)
    return results


def kit_key(kit: dict) -> tuple[str, str, str]:
    grade = str(kit.get("grade") or "")
    name = str(kit.get("name") or "")
    if grade and grade.upper() != "OTHER":
        name = re.sub(
            rf"^{re.escape(grade)}(?=\s+|[\u4e00-\u9fff])",
            "",
            name,
            flags=re.IGNORECASE,
        ).strip()
    return (
        norm_key(name),
        grade,
        str(kit.get("scale") or ""),
    )


def build_kit(item: dict, result: dict, args: argparse.Namespace, service: CatalogService) -> tuple[dict, dict]:
    result = result or {}
    name, name_note = choose_name(item["name"], result.get("name", ""), args.name_mode)
    if not name:
        name = item["name"]

    result_grade = str(result.get("grade") or "")
    grade = item["grade"] or (result_grade if result_grade in GRADE_KEYS else "")
    if grade not in GRADE_KEYS:
        grade = "OTHER"

    raw_scale = item["scale"] or str(result.get("scale") or "")
    scale_match = SCALE_RE.search(raw_scale) if raw_scale else None
    if scale_match:
        scale = f"1/{scale_match.group(1)}"
    elif raw_scale and NO_SCALE_RE.search(raw_scale):
        scale = "无比例"
    else:
        scale = implied_scale(grade, "") or "无比例"

    series = str(result.get("series") or "").strip()
    if not series:
        try:
            series = service._infer_series(name) or ""  # noqa: SLF001 - 复用出处推断
        except Exception:
            series = ""

    notes: list[str] = []
    if name_note:
        notes.append(name_note)
    if result.get("reviewCover"):
        notes.append("候选封面待确认，未自动写入")
    if item["grade"] and result_grade and result_grade != "OTHER" and item["grade"] != result_grade:
        notes.append(f"级别不一致（输入 {item['grade']} / 资料 {result_grade}）")
    if args.note_source and result.get("source"):
        notes.append(f"资料源：{result['source']}")

    trimmed_name = name[:60]
    if trimmed_name != name:
        notes.append("名称超过 60 字已截断")
        name = trimmed_name
    trimmed_series = series[:40]
    if trimmed_series != series:
        notes.append("作品名超过 40 字已截断")
        series = trimmed_series

    digest = hashlib.sha1(f"{norm_key(name)}|{grade}|{scale}".encode("utf-8")).hexdigest()[:10]
    timestamp = now_iso()
    kit = {
        "id": f"kit-{digest}",
        "name": name,
        "grade": grade,
        "scale": scale,
        "series": series,
        "status": args.status,
        "rating": 0,
        "price": None,
        "purchaseDate": "",
        "buildDate": "",
        "channel": "",
        "notes": "",
        "image": str(result.get("image") or ""),
        "photos": [],
        "createdAt": timestamp,
        "updatedAt": timestamp,
        "reviewStatus": "approved",
        "submittedAt": "",
        "reviewedAt": "",
    }
    meta = {
        "source": str(result.get("source") or ("内置资料库" if result.get("local") else "")),
        "official": str(result.get("name") or ""),
        "notes": "；".join(notes),
        "lookup": str(result.get("status") or ""),
    }
    return kit, meta


def load_kits(path: Path) -> list[dict]:
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    if isinstance(data, dict):
        data = data.get("kits")
    if not isinstance(data, list):
        raise ValueError("不是有效的档案备份（缺少 kits 列表）")
    kits = []
    for entry in data:
        if isinstance(entry, dict) and str(entry.get("name") or "").strip():
            kits.append(entry)
    return kits


def find_merge_source(root: Path) -> Path | None:
    """自动寻找站点现有档案：账号档案 > 旧版 archive.json > 最近一次导出的备份。"""
    accounts = sorted(
        (root / "data" / "accounts").glob("*/archive.json"),
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    )
    if accounts:
        return accounts[0]
    legacy = root / "data" / "archive.json"
    if legacy.is_file():
        return legacy
    exports = sorted(
        root.glob("gunpla-archive-20[0-9][0-9]-[0-9][0-9]-[0-9][0-9].json"),
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    )
    if exports:
        return exports[0]
    return None


def write_json_atomic(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.tmp")
    text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    temporary.write_text(text, encoding="utf-8")
    temporary.replace(path)


def write_report(path: Path, rows: list[list[str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(
            ["行号", "输入", "状态", "录入名称", "级别", "比例", "作品出处", "封面", "官方名称", "来源", "备注"]
        )
        writer.writerows(rows)


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="批量自动录入高达模型信息，生成可导入网站的 JSON 备份。",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "示例：\n"
            "  python auto_import.py models.txt\n"
            "  python auto_import.py models.txt --merge-from gunpla-archive-2026-12-03.json\n"
            "  python auto_import.py models.txt --dry-run\n"
            "  python auto_import.py models.txt --status completed --name-mode input\n"
        ),
    )
    parser.add_argument("input", help="待录入清单（UTF-8 文本，每行一台机体）")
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
        help="名称策略：auto 自动补全（默认）、input 保留输入、official 用官方名",
    )
    parser.add_argument("--offline", action="store_true", help="只查内置资料库，不联网")
    parser.add_argument("--allow-duplicate", action="store_true", help="重复机体也照常写入")
    parser.add_argument("--limit", type=int, help="只处理清单前 N 行（调试用）")
    parser.add_argument("--dry-run", action="store_true", help="只显示识别结果，不写 JSON")
    parser.add_argument("--note-source", action="store_true", help="把资料源写入档案备注")
    parser.add_argument("--data-dir", help="catalog 缓存目录（默认项目下的 data/）")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    configure_console()
    args = parse_args(argv)

    input_path = Path(args.input).expanduser()
    if not input_path.is_file():
        print(f"找不到清单文件：{input_path}")
        return 2

    try:
        lines = input_path.read_text(encoding="utf-8-sig").splitlines()
    except OSError as error:
        print(f"读取清单失败：{error}")
        return 2

    items: list[dict] = []
    skipped_rows: list[list[str]] = []
    for number, raw in enumerate(lines, 1):
        stripped = raw.strip()
        if not stripped or stripped.startswith("#") or stripped.startswith("//"):
            continue
        parsed = parse_line(stripped)
        if not parsed["name"]:
            skipped_rows.append(
                [str(number), stripped, "跳过", "", "", "", "", "", "", "", "未能解析出机体名称"]
            )
            continue
        parsed["line"] = number
        parsed["raw"] = stripped
        items.append(parsed)
        if args.limit and len(items) >= args.limit:
            break

    if not items:
        print("清单里没有可录入的机体。")
        return 2

    data_dir = Path(args.data_dir).expanduser() if args.data_dir else ROOT / "data"
    try:
        service = CatalogService(ROOT, data_dir)
    except Exception as error:  # pragma: no cover - 环境问题
        print(f"初始化资料库失败：{error}")
        return 1

    mode_label = "只查内置资料库" if args.offline else "内置资料库 + 联网"
    print(f"共 {len(items)} 台待录入（{mode_label}）")

    try:
        results = lookup_items(service, items, args.offline)
    except KeyboardInterrupt:
        print("\n已取消。")
        return 130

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
    added = duplicates = unrecognized = 0

    for item, result in zip(items, results):
        kit, meta = build_kit(item, result, args, service)
        lookup_status = meta["lookup"]
        if lookup_status == "matched":
            state = "已识别"
        elif lookup_status == "error":
            state = "查询失败"
        else:
            state = "未匹配"
        if state != "已识别":
            unrecognized += 1

        key = kit_key(kit)
        if key in seen and not args.allow_duplicate:
            duplicates += 1
            rows.append(
                [
                    str(item["line"]),
                    item["raw"],
                    "重复跳过",
                    kit["name"],
                    kit["grade"],
                    kit["scale"],
                    kit["series"],
                    kit["image"],
                    meta["official"],
                    meta["source"],
                    meta["notes"],
                ]
            )
            print(f"  {item['line']:>3} 重复跳过 | {kit['name']}")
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
                str(item["line"]),
                item["raw"],
                state,
                kit["name"],
                kit["grade"],
                kit["scale"],
                kit["series"],
                kit["image"],
                meta["official"],
                meta["source"],
                meta["notes"],
            ]
        )
        series_label = kit["series"] or "出处待补"
        note_suffix = f"  [{meta['notes']}]" if meta["notes"] else ""
        print(
            f"  {item['line']:>3} {state:<4} | {kit['grade']:<4} {kit['scale']:<6} | "
            f"{kit['name']} | {series_label}{note_suffix}"
        )

    rows.extend(skipped_rows)
    rows.sort(key=lambda row: int(row[0]))

    for row in skipped_rows:
        print(f"  {row[0]:>3} 跳过 | {row[1]}（{row[-1]}）")

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    out_path = Path(args.out).expanduser() if args.out else ROOT / f"gunpla-archive-import-{stamp}.json"
    report_path = Path(args.report).expanduser() if args.report else out_path.with_suffix(".csv")

    if args.dry_run:
        print("\n--dry-run：未写入 JSON 备份。")
    else:
        payload = {
            "app": "MODEL ARCHIVE",
            "version": 1,
            "exportedAt": now_iso(),
            "generatedBy": "auto_import.py",
            "kits": merged,
        }
        write_json_atomic(out_path, payload)

    write_report(report_path, rows)

    print()
    print(
        f"结果：新增 {added} 台，重复跳过 {duplicates} 台，未识别 {unrecognized} 台，"
        f"清单无效行 {len(skipped_rows)} 行（新档案状态：{STATUS_LABELS[args.status]}）"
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


if __name__ == "__main__":
    sys.exit(main())
