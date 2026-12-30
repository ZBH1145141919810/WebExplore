"""Order-specific extraction. No network access or persistent OCR cache."""
from __future__ import annotations

import difflib
import hashlib
import io
import re
import tempfile
from datetime import date
from functools import lru_cache
from pathlib import Path

import kit_match as km
import ocr_import as ocr
from auto_import import GRADE_KEYS, implied_scale
from catalog import ALIASES, _normalize_grade

HIGH, MEDIUM = 95, 75
SUGGEST = {"已付款": "待发货", "已发货": "运输中", "已签收": "已购入", "预售": "预订中",
           "已取消": "忽略", "已退款": "确认是否移除", "未知": "待核对"}
STATES = [
    ("已退款", r"退款成功|已退款|退款完成|refunded"),
    ("已取消", r"已取消|交易关闭|取消订单|cancelled|canceled"),
    ("已签收", r"已签收|交易成功|已收货|已完成|delivered|completed"),
    ("已发货", r"已发货|运输中|待收货|shipped|in transit"),
    ("预售", r"预售|预订|定金|订金|尾款|pre[- ]?order"),
    ("已付款", r"已付款未发货|已付款|已支付|待发货|付款成功|已付未发货|\bpaid\b"),
]
CATEGORIES = [
    ("水贴", r"水[贴帖]|贴纸|decals?|sticker"),
    ("工具", r"剪钳|水口钳|刻线|砂纸|喷笔|工具|打磨|工具钳|nipper"),
    ("颜料", r"油漆|涂料|消光漆|颜料|马克笔|喷罐|补土|稀释剂|paint"),
    ("展示支架", r"支架|地台|展示架|底座|台座|展示盒|action base"),
    ("扩展配件", r"空盒|扩展包|武器包|配件|改件|补件|替换件|特效件|灯组|扩张包|option parts|expansion set"),
]
BRANDS = {"万代": r"万代|bandai", "田宫": r"田宫|tamiya", "寿屋": r"寿屋|kotobukiya",
          "长谷川": r"长谷川|hasegawa", "青岛社": r"青岛社|aoshima", "摩动核": "摩动核",
          "良笑社": r"良笑社|good smile", "龙桃子": "龙桃子", "大班": "大班", "模寿": "模寿"}
DATE_RE = re.compile(r"(?<!\d)(20\d\d)[-./年](\d{1,2})[-./月](\d{1,2})日?(?!\d)")
QTY_RE = re.compile(r"(?:数量\s*[:：]?\s*|[×*]|(?<![a-zA-Z0-9-])[xX]\s*)(\d{1,3})(?![\da-zA-Z])")
ORDER_RE = re.compile(r"(?:订单(?:编?号|编号|ID)|order\s*(?:no\.?|id|#))[\s:：#]*([a-z0-9-]{5,64})", re.I)
PRIVATE = re.compile(r"(?:收件人|收货人|收货地址|配送地址|送至|联系人|姓名|地址|电话|手机号码?|邮编|运单|物流单|快递单|邮箱|验证码|支付账号|付款人|买家|卖家|用户昵称|收货信息|shipping address|recipient|bill to|ship to|customer|phone|address|e-?mail|password)\s*[:：]?", re.I)
PII = re.compile(r"https?://\S+|[\w.+-]+@[\w.-]+|\+?86[- ]?1[\d* -]{10,14}|1[3-9][\d* -]{9,12}|\d{8,}|[\w\u4e00-\u9fff]*\*{2,}\w*")
MODELS = re.compile(r"高达|鋼彈|敢达|gundam|gunpla|拼装模型|机甲模型|模型套件|塑料模型|军模|模型车|车模|舰模|飞机模型|坦克模型|战车模型|手办|机娘|四驱车|组装模型|模型玩具|model kit|plastic model|プラモデル", re.I)
UNRELATED = re.compile(r"手机壳|短袖|T恤|卫衣|抱枕|鼠标垫|壁纸|海报|钥匙扣|挂件|漫画|笔记本|贴膜|背包|游戏卡|耳机|马克杯|积木灯|雨伞", re.I)


def clean(value, limit=120):
    text = km.normalize_text(str(value or "")[:500])
    text = PRIVATE.split(text, maxsplit=1)[0]
    text = ORDER_RE.sub(" ", text)
    text = re.split(r"(?:\+?86[- ]?)?1[3-9][\d* -]{9,12}|[\w.+-]+@[\w.-]+|(?:省|自治区|直辖市).{1,25}(?:市|区|县)", text)[0]
    text = PII.sub(" ", text)
    return " ".join(re.sub(r"[<>\x00-\x1f]", " ", text).split())[:limit]


def digest(*parts):
    return hashlib.sha256("\x1f".join(map(str, parts)).encode()).hexdigest()[:32]


def parse_date(value):
    match = DATE_RE.search(str(value))
    if match:
        try:
            return date(*map(int, match.groups())).isoformat()
        except ValueError:
            pass
    return ""


def status(text):
    return next((label for label, pattern in STATES if re.search(pattern, text, re.I)), "未知")


def money(value):
    text = str(value if value is not None else "").replace(",", "").strip()
    match = re.fullmatch(r"[¥￥$]?\s*(\d{1,8}(?:\.\d{1,2})?)\s*元?", text)
    return round(float(match[1]), 2) if match else None


def edition(title):
    versions = []
    for key, label in [("ka", "Ver.Ka"), ("limited", "限定版"), ("clear", "透明版"),
                       ("plated", "电镀版"), ("rebuild", "改修型"), ("revive", "新生版"),
                       ("zeon", "吉翁军"), ("efsf", "联邦军"), ("ff", "福冈版"),
                       ("resonance", "共鸣版"), ("custom", "专用型")]:
        if key in km.variants(title):
            versions.append(label)
    versions.extend(sorted(v for v in km.variants(title) if v[0].isdigit()))
    if re.search("特殊涂装|特殊涂层|特别涂装|特殊配色|special coating", title, re.I):
        versions.append("特殊涂装")
    if re.search("普通版|通常版|标准版", title):
        versions.append("普通版")
    return " · ".join(versions) or "未注明版本"


def product_id(entry):
    m = re.search(r"/detail/id/(\d+)", entry.get("sourceUrl", ""))
    if m:
        return "bandai:" + m[1]
    image = re.fullmatch(r"/covers/lib-bandai-(\d+)\.jpg", entry.get("image", ""))
    return "bandai:" + image[1] if image else ""


def code_matches(entry, code):
    if not code:
        return False
    keys = [entry["id"], product_id(entry), *entry.get("productCodes", [])]
    return code.casefold() in {str(k).casefold() for k in keys if k}


def signature(image):
    # Perceptual descriptor on the entire box. Uniform/blank areas carry no evidence.
    from PIL import ImageOps
    image = ImageOps.exif_transpose(image).convert("RGB")
    small = image.resize((12, 10))
    rgb = small.tobytes()
    grey = small.convert("L").tobytes()
    if max(grey) - min(grey) < 45:
        return None
    return rgb, [grey[i] < grey[i + 1] for i in range(119) if i % 12 != 11]


@lru_cache(maxsize=128)
def cover_signature(path):
    from PIL import Image
    with Image.open(path) as image:
        return signature(image)


def visual_scores(service, payload):
    try:
        from PIL import Image
    except ImportError:
        return {}
    scores = {}
    with Image.open(io.BytesIO(payload)) as image:
        if image.width * image.height > 24_000_000:
            raise ValueError("图片超过 2400 万像素，请缩小后重试。")
        sig = signature(image)
    if sig:
        for entry in service.local_entries:
            try:
                ref = cover_signature(service.root / entry["image"].lstrip("/"))
            except (OSError, ValueError, KeyError):
                continue
            if ref:
                delta = sum(abs(a-b) for a, b in zip(sig[0], ref[0])) / len(sig[0]) / 255
                hamming = sum(a != b for a, b in zip(sig[1], ref[1])) / len(sig[1])
                scores[entry["id"]] = round(100 * (1 - .6 * delta - .4 * hamming))
    return scores


def picture_rows(service, payload, suffix):
    """Run on this server only and remove every temporary OCR artifact on exit."""
    scores = visual_scores(service, payload)
    best = sorted(scores, key=scores.get, reverse=True)
    strong = bool(best and scores[best[0]] >= 90 and
                  (len(best) == 1 or scores[best[0]] - scores[best[1]] >= 6))
    with tempfile.TemporaryDirectory(prefix="model-order-") as folder:
        root = Path(folder)
        image = root / ("order" + suffix)
        image.write_bytes(payload)
        try:
            data = ocr.run_ocr(image, root, ocr.DEFAULT_LANGUAGE, use_cache=False)
        except ocr.OcrError:
            if not strong:
                raise
            data = {}
    lines = ocr.normalize_lines(data)
    cutoff = ocr.candidate_cutoff(lines, ocr.median_height(lines))
    if cutoff is not None:
        lines = [line for line in lines if line["y"] <= cutoff]
    text = "\n".join(line["text"] for line in lines)
    # Parse payment, dates and delivery details separately. Never join them to a model name.
    product_lines = []
    for line in lines:
        value = line["text"]
        if PRIVATE.search(value) or ORDER_RE.search(value) or DATE_RE.search(value) or status(value) != "未知":
            if not (MODELS.search(value) or km.title_grade(value)):
                continue
            value = DATE_RE.sub(" ", value)
            value = re.sub(r"(?<!\d)\d\d?:\d\d(?::\d\d)?(?!\d)", "", value)
        if "实付" in value or "合计" in value:
            continue
        value = clean(value, 180)
        if value:
            product_lines.append({**line, "text": value})
    items = ocr.image_candidates({"lines": product_lines})
    for line in product_lines:
        t = line["text"]
        if any(re.search(regex, t, re.I) for _, regex in CATEGORIES) or (
                not items and MODELS.search(t) and not ocr.is_ui_noise(t)):
            if t not in [item["block"] for item in items]:
                items.append({"block": t, "price": ocr.block_price(t)})
    if strong and not items:
        # This is a suggested identity inferred from pixels, never a confirmed order.
        entry = next(e for e in service.local_entries if e["id"] == best[0])
        items = [{"block": entry["grade"] + " " + entry["name"], "visualOnly": True}]
    rows = []
    order = ORDER_RE.search(text)
    dates = {d for line in lines if (d := parse_date(line["text"]))}
    date_hint = next((parse_date(l["text"]) for l in lines if re.search(
        "下单时间|购买时间|付款时间|下单日期|购买日期|订单时间", l["text"]) and parse_date(l["text"])), "")
    paid = ocr.paid_price(lines)
    multi_order = len(ORDER_RE.findall(text)) > 1
    for item in items[:50]:
        single = len(items) == 1
        block = item["block"]
        q = QTY_RE.search(text if single else block)
        rows.append({
            "title": block, "price": paid if single and paid is not None else item.get("price"),
            "quantity": q[1] if q else 1, "status": status(text if single else block),
            "date": "" if multi_order else date_hint or (next(iter(dates)) if len(dates) == 1 else ""),
            "orderRef": digest(order[1]) if order and len(ORDER_RE.findall(text)) == 1 else "",
            "_scores": scores if single else {}, "_visualOnly": item.get("visualOnly", False),
            "_ambiguous": multi_order,
        })
    return rows


def choose_cover(service, name, grade, scale, code="", scores=None):
    """Rank verified product number, suit + grade + scale, name, image, fuzzy name."""
    scores = scores or {}
    key = km.name_key(name)
    known = next((e for e in service.local_entries if code_matches(e, code)), None)
    codes = km.model_codes(name)
    mods = km.variants(name)
    if not key or len(km.title_scales(name)) > 1 or len(set(km.grade_tokens(name))) > 1:
        return None, 0, "请核对型号与级别"
    ranked = []
    for entry in service.local_entries:
        if grade and grade != "OTHER" and grade != entry["grade"]:
            continue
        if scale and scale != entry["scale"]:
            continue
        if not (service.root / entry["image"].lstrip("/")).is_file():
            continue
        target = entry["name"] + " " + entry.get("english", "")
        entry_codes = km.model_codes(target)
        exact = key in entry["_names"]
        if codes and entry_codes and not codes.issubset(entry_codes) and not exact:
            continue
        if mods & km.GRADE_VARIANTS != entry["_grade_variants"]:
            continue
        if not exact and (mods != km.variants(target) or "特殊涂装" in edition(name)
                          or re.search("限定|专用|改修|特装|新生|透明", name) and not mods):
            continue
        if known and entry is not known:
            continue
        same_name = exact or any(km.identity_score(name, n, ALIASES)
                                for n in [entry["name"], entry.get("english", "")])
        visual = scores.get(entry["id"], 0)
        if same_name and code_matches(entry, code):
            rank, reason = 100, "商品编号与机体一致"
        elif same_name and codes and grade == entry["grade"] and scale == entry["scale"]:
            rank, reason = 99, "机体编号、级别与比例一致"
        elif same_name:
            rank, reason = (97 if exact else 94), "名称与版本一致"
        elif visual >= 90 and (not codes or codes & entry_codes) and (
                not key or key in {"高达", "gundam", "模型", "gunpla"} or
                any(difflib.SequenceMatcher(None, key, n).ratio() >= .75 for n in entry["_names"])):
            rank, reason = 83, "图片相似，需核对版本"
        else:
            ratio = max((difflib.SequenceMatcher(None, key, n).ratio() for n in entry["_names"] if n), default=0)
            if len(key) < 4 or ratio < .84 or codes or "自由" in key or "freedom" in key:
                continue
            rank, reason = 68, "名称相近，需手选封面"
        ranked.append((rank, visual, reason, entry))
    if not ranked:
        return None, 0, "未找到相同版本，请手动匹配"
    ranked.sort(key=lambda item: item[:2], reverse=True)
    rank, visual, reason, entry = ranked[0]
    if len(ranked) > 1 and rank == ranked[1][0] and visual - ranked[1][1] < 6:
        return None, 0, "存在多个版本，请补全型号"
    if not grade or grade == "OTHER":
        rank, reason = min(85, rank), "级别未明确，需核对"
    if not scale:
        rank = min(rank, 94)
    return entry, rank, reason


def recognize(service, raw):
    if not isinstance(raw, dict):
        return None
    raw_title = km.normalize_text(str(raw.get("title") or "")[:300])
    date_text = str(raw.get("date") or "")
    purchased = parse_date(date_text or raw_title)
    title = clean(DATE_RE.sub(" ", raw_title))
    if not title or UNRELATED.search(title) or (date_text and not purchased):
        return None
    code = str(raw.get("productCode") or "").strip()
    if not re.fullmatch(r"[\w:-]{1,50}", code, re.ASCII):
        code = ""
    by_code = next((e for e in service.local_entries if code_matches(e, code)), None)
    if by_code and km.name_key(title) in {"", "模型", "高达", "高达模型", "gundam"}:
        title = by_code["name"]
    raw_grade = km.title_grade(str(raw.get("grade", ""))[:20])
    if raw_grade and not km.title_grade(title):
        title = raw_grade + " " + title
    category = next((label for label, pat in CATEGORIES if re.search(pat, title, re.I)), "模型本体")
    local_alias = any(km.name_key(title) in entry["_names"] for entry in service.local_entries)
    if not (by_code or local_alias or MODELS.search(title) or ocr.product_score(title) >= 10 or (
            category != "模型本体" and (km.title_grade(title) or re.search(r"模型|水口钳|水贴|万代|田宫", title)))):
        return None
    if category != "模型本体" and not (MODELS.search(title) or km.title_grade(title) or
            re.search(r"模型|水口钳|水贴|万代|田宫|寿屋|gunpla", title, re.I)):
        return None
    title = re.sub(r"^(商品名称|商品标题|商品名|商品|名称|品名|产品名称)\s*[:：]", "", title)
    order_state = status(str(raw.get("status", ""))[:64] + " " + title)
    q = QTY_RE.search(title)
    units = str(raw.get("quantity") or (q[1] if q else 1)).strip()
    qty = int(units) if re.fullmatch(r"[1-9]\d?", units) else 1
    price = money(raw.get("price"))
    if price is None:
        price = ocr.block_price(title)
    brand_text = str(raw.get("brand") or "")[:32] + " " + title
    brand = next((b for b, pat in BRANDS.items() if re.search(pat, brand_text, re.I)), "")
    title = QTY_RE.sub("", title)
    for _, pat in STATES:
        title = re.sub(pat, "", title, flags=re.I)
    title = re.sub("下单时间|下单日期|购买日期|订单时间|实付金额|实付|付款时间", " ", title)
    parsed = ocr.clean_title(title)
    name = clean(parsed["name"] or title, 60)
    grade = _normalize_grade(raw_grade)
    token = km.title_grade(title)
    grade = grade if grade in GRADE_KEYS else parsed["grade"]
    scale = str(raw.get("scale") or "")
    scale = scale if re.fullmatch(r"1/\d{2,3}|无比例", scale) else parsed["scale"]
    if not name or (not by_code and km.name_key(name) in {"高达", "gundam", "模型", "gunpla"}):
        return None
    conflict = bool((grade and parsed["grade"] and grade != parsed["grade"]) or
                    (scale and parsed["scale"] and scale != parsed["scale"]) or
                    ocr.looks_bundled(title, name) or raw.get("_ambiguous") or
                    len(km.title_scales(title)) > 1)
    if conflict or category != "模型本体":
        entry, score, reason = None, 0, "多商品或字段冲突" if conflict else category
    else:
        entry, score, reason = choose_cover(service, name, grade, scale, code, raw.get("_scores"))
        if entry and raw.get("_scores") and max(raw["_scores"].values()) >= 90 and raw["_scores"].get(entry["id"], 0) < 85:
            entry, score, reason = None, 0, "图片与文字不一致，请核对"
    if entry and brand and brand != "万代":
        entry, score, reason = None, 0, "厂商不同，请手动匹配"
    if raw.get("_visualOnly"):
        score, reason = min(83, score), "仅图片相似，需核对"
    if units != str(qty):
        score, reason = min(70, score), "购买数量异常，请核对"
    if entry and not brand:
        brand = "万代"
    grade = grade or (entry["grade"] if entry else "OTHER")
    scale = scale or (entry["scale"] if entry else implied_scale(grade, "")) or "无比例"
    matched_title = entry["name"] if entry else ""
    codes = km.model_numbers(name)
    if entry and not codes:
        for alias in [entry.get("english", ""), *entry.get("exactNames", [])]:
            codes = km.model_numbers(alias)
            if codes:
                break
    order_ref = str(raw.get("orderRef") or "")
    if not re.fullmatch("[0-9a-f]{32,64}", order_ref):
        order_ref = ""
    # A screenshot and a browser import must agree on the same order reference.
    order_ref = order_ref[:32]
    identity = (entry["id"] if entry and score >= MEDIUM else km.name_key(name), grade, scale, category)
    key = digest(order_ref, *identity) if order_ref else digest(purchased, price, qty, *identity)
    return {
        "id": key, "hasOrder": bool(order_ref), "name": name, "grade": grade,
        "line": token or grade, "scale": scale, "quantity": qty, "price": price,
        "purchaseDate": purchased, "orderStatus": order_state, "suggestion": SUGGEST[order_state],
        "category": category, "brand": brand, "edition": edition(title),
        "modelCode": ", ".join(codes), "productCode": code if by_code else "",
        "series": entry["series"] if entry else service._infer_series(name),
        "image": entry["image"] if entry and score >= MEDIUM else "",
        "candidate": entry["image"] if entry and score < MEDIUM else "",
        "coverTitle": matched_title, "score": score or (55 if category == "模型本体" else 0),
        "reason": reason, "stage": "ignored" if order_state == "已取消" or category != "模型本体" else "pending",
    }
