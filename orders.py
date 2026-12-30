"""Private order inbox and per-browser grants, scoped to a signed-in archive."""
from __future__ import annotations

import calendar
import json
import re
import secrets
import threading
import time
from datetime import date, datetime, timedelta, timezone
from http.cookies import SimpleCookie

import auto_import
import kit_match as km
import ocr_import
from order_recognition import HIGH, MEDIUM, SUGGEST, clean, digest, money, parse_date, picture_rows, recognize

SOURCES = {"images": "截图 / 相机", "files": "订单文件", "folder": "指定文件夹",
           "mail": "邮件文件", "link": "商品链接"}
FREQUENCY = {"once", "open", "daily", "weekly", "manual"}
IMAGES = {"image/jpeg": ".jpg", "image/jpg": ".jpg", "image/png": ".png",
          "image/webp": ".webp", "image/bmp": ".bmp", "image/tiff": ".tiff"}
MAX_ROWS = 500
MAX_FILES = 30
OCR_SLOTS = threading.BoundedSemaphore(2)
ZONE = timezone(timedelta(hours=8))


class OrderError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def require(test, message="请先在本设备授权，再继续操作。", status=403):
    if not test:
        raise OrderError(message, status)


def now():
    return datetime.now(ZONE).isoformat(timespec="seconds")


def window(grant, today=None):
    today = today or datetime.now(ZONE).date()
    span = grant["period"]
    if span == "custom":
        return grant["from"], grant["to"]
    if span in ("half", "year"):
        month = today.month - (6 if span == "half" else 12)
        year = today.year - int(month <= 0)
        month = (month - 1) % 12 + 1
        start = date(year, month, min(today.day, calendar.monthrange(year, month)[1]))
    else:
        start = today - timedelta(days=int(span) - 1)
    return start.isoformat(), today.isoformat()


def new_grant(data):
    require(data.get("agree") is True, "必须明确同意后才能开启。")
    device = data.get("device")
    scope = data.get("scope")
    require(device in ("desktop", "mobile") and scope in ("current", "all", device),
            "只能授权本设备。请在另一台设备上独立开启。", 400)
    sources = data.get("sources")
    require(isinstance(sources, list) and sources and all(isinstance(s, str) and s in SOURCES for s in sources),
            "请选择有效的访问来源。", 400)
    frequency = data.get("frequency")
    require(isinstance(frequency, str) and frequency in FREQUENCY, "请选择扫描频率。", 400)
    require(frequency in ("once", "manual") or "folder" in sources, "自动扫描需要授权指定文件夹。", 400)
    period = data.get("period")
    require(period in ("7", "30", "90", "half", "year", "custom"), "请选择时间范围。", 400)
    start, end = parse_date(data.get("from")), parse_date(data.get("to"))
    if period == "custom":
        require(start and end and start <= end <= now()[:10], "请检查起止日期，不可晚于今天。", 400)
    return {"id": secrets.token_hex(10), "device": device, "scope": scope, "sources": sorted(set(sources)),
            "period": period, "from": start, "to": end, "frequency": frequency,
            "autoAdd": data.get("autoAdd") is True, "undated": data.get("undated") is True,
            "imageUpload": data.get("imageUpload") is True, "paused": False, "used": False,
            "created": now(), "last": "", "lastAuto": 0, "expiresAt": int(time.time()) + 2592000}


def state_from(path):
    if not path.exists():
        return {"devices": {}, "rows": {}, "history": []}
    try:
        db = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(db["devices"], dict) or not isinstance(db["rows"], dict):
            raise TypeError
        db["devices"] = {k: d for k, d in db["devices"].items() if d.get("expiresAt", 0) > time.time()}
        return db
    except (ValueError, KeyError, TypeError, OSError):
        raise OrderError("无法读取订单中心，已停止扫描，请检查私有数据目录。", 503)


def public_grant(grant):
    if not grant:
        return None
    return {**{k: v for k, v in grant.items() if k != "job"}, "range": window(grant)}


def has_copy(row, kits):
    return any(k["id"] == "kit-o-" + row["id"] + "-1" for k in kits)


def duplicate(row, kits):
    names = {km.name_key(row["name"]), km.name_key(row.get("coverTitle", ""))} - {""}
    return any(k["grade"] == row["grade"] and k["scale"] == row["scale"] and
               km.name_key(k["name"]) in names for k in kits)


def response(db, grant, store, include=False):
    result = {"grant": public_grant(grant), "devices": [public_grant(d) for d in db["devices"].values()],
              "high": HIGH, "medium": MEDIUM, "count": len(db["rows"])}
    if include and grant:
        kits = store.archive["kits"]
        ids = {k["id"] for k in kits}
        existing = {(k["grade"], k["scale"], km.name_key(k["name"])) for k in kits}
        result.update(history=db["history"], rows=[
            {**r, "duplicate": any((r["grade"], r["scale"], km.name_key(n)) in existing
                                    for n in (r["name"], r["coverTitle"]) if n),
             "inArchive": "kit-o-" + r["id"] + "-1" in ids}
            for r in reversed(list(db["rows"].values()))])
    return result


def read_payload(handler, limit=2_000_000):
    try:
        data = json.loads(handler._read_raw_body(limit).decode("utf-8"))
    except (UnicodeError, ValueError, RecursionError):
        raise OrderError("订单数据格式有误。")
    require(isinstance(data, dict), "订单数据格式有误。", 400)
    return data


def check_job(grant, ticket, source=None):
    require(grant and not grant["paused"], "授权已暂停或被撤销，未继续扫描。")
    job = grant.get("job")
    require(job and job["id"] == ticket and job["expires"] > time.time(), "扫描已失效，请重新开始。")
    if source is not None:
        require(source == job["source"] and source in grant["sources"], "该来源未获得本设备授权。")
    return job


def begin(grant, data):
    require(grant and not grant["paused"])
    source = data.get("source")
    require(source in grant["sources"], "该来源未授权。")
    require(not grant["used"], "本次授权已经使用，请重新授权。")
    active = grant.get("job")
    require(not active or active["expires"] < time.time(), "本设备已有扫描在进行，请稍后重试或暂停。", 409)
    auto = data.get("automatic") is True
    if auto:
        frequency = grant["frequency"]
        require(source == "folder" and frequency in ("open", "daily", "weekly"), "自动扫描未授权。")
        delay = {"open": 0, "daily": 86400, "weekly": 604800}[frequency]
        require(time.time() >= grant["lastAuto"] + delay, "未到下次自动扫描时间。", 409)
        grant["lastAuto"] = int(time.time())
    grant["used"] = grant["frequency"] == "once"
    grant["job"] = {"id": secrets.token_urlsafe(20), "source": source, "expires": time.time() + 900,
                    "automatic": auto, "files": 0, "found": 0, "skipped": 0,
                    "duplicates": 0, "added": 0, "errors": 0}
    return grant["job"]["id"]


def finish(db, grant, aborted=False):
    job = grant.pop("job", None)
    if job:
        grant["last"] = now()
        record = {k: v for k, v in job.items() if k not in ("id", "expires")}
        db["history"] = [dict(record, at=grant["last"], stopped=aborted), *db["history"][:49]]


def add_kits(store, rows):
    """Use stable private line IDs and one archive transaction, including quantities."""
    records = []
    for row in rows:
        require(row["category"] == "模型本体" and row["orderStatus"] not in ("已取消", "已退款"),
                "配件、已取消和退款订单不可直接入库。", 400)
        quantity = row["quantity"]
        total = round(row["price"] * 100) if row["price"] is not None else None
        for i in range(quantity):
            price = None if total is None else (total // quantity + int(i < total % quantity)) / 100
            records.append({"id": f"kit-o-{row['id']}-{i+1}", "name": row["name"],
                            "grade": row["grade"], "series": row["series"], "scale": row["scale"],
                            "status": "backlog", "purchaseDate": row["purchaseDate"],
                            "price": price, "image": row["image"], "channel": "订单导入"})
        require(len(records) <= 500, "本次入库数量过多，请分批确认。", 400)
    count = store.create_order_kits(records) if records else 0
    for row in rows:
        row.update(stage="added", addedAt=now())
    return count


def can_auto_add(grant, row, kits):
    return (grant["autoAdd"] and row["score"] >= HIGH and row["stage"] == "pending"
            and row["hasOrder"] and row["purchaseDate"] and row["image"] and
            row["orderStatus"] in ("已付款", "已发货", "已签收") and
            row["category"] == "模型本体" and not duplicate(row, kits) and not has_copy(row, kits))


def merge_results(db, grant, job, store, rows, legacy=False):
    first, last = window(grant)
    accepted, previous, automatic, skipped = [], 0, [], 0
    kits = store.archive["kits"]
    for row in rows:
        if not row:
            skipped += 1
            continue
        when = row["purchaseDate"]
        if not (first <= when <= last if when else grant["undated"] and not job["automatic"]):
            skipped += 1
            continue
        row.update(source=job["source"], seenAt=now())
        if legacy:
            if row["stage"] == "pending":
                accepted.append(row)
            continue
        key = row["id"]
        old = db["rows"].get(key)
        if old:
            previous += 1
            # Reconcile delivery only. Never change a user's chosen image or archive record.
            state = row["orderStatus"]
            if state != "未知" and state != old["orderStatus"]:
                old.update(orderStatus=state, suggestion=SUGGEST[state], seenAt=now())
                if state == "已退款" or (state == "已取消" and old.get("addedAt")):
                    old["stage"] = "alert"
                elif state == "已取消":
                    old["stage"] = "ignored"
                elif old["stage"] == "alert":
                    old["stage"] = "added" if old.get("addedAt") else "pending"
                automatic = [r for r in automatic if r["id"] != key]
            continue
        require(len(db["rows"]) < MAX_ROWS, "订单中心已满，请先清理已处理记录。", 409)
        if row["orderStatus"] == "已退款":
            row["stage"] = "alert"
        elif has_copy(row, kits):
            row["stage"] = "added"
            previous += 1
        elif can_auto_add(grant, row, kits) and not duplicate(row, automatic):
            automatic.append(row)
        if not when:
            row.update(score=min(row["score"], MEDIUM - 1), reason="缺少订单日期，请核对时间范围")
        db["rows"][key] = row
        accepted.append(row)
    added = add_kits(store, automatic)
    job["added"] += added
    job["found"] += len(accepted)
    job["duplicates"] += previous
    job["skipped"] += skipped
    return {"ids": [r["id"] for r in accepted], "added": added, "skipped": skipped, "duplicates": previous}


def legacy_items(rows, store):
    items = []
    for r in rows:
        if not r or not r.get("source") or r["stage"] != "pending":
            continue
        kit = {k: r[k] for k in ("name", "grade", "scale", "series", "image", "price", "purchaseDate")}
        kit.update(name=ocr_import.format_ocr_name(r["name"], r["grade"]), status="backlog")
        if r["score"] < HIGH:
            kit["image"] = ""
        items.append({"kit": kit, "source": "订单识别", "price": r["price"], "raw": r["name"],
                      "notes": r["reason"], "official": r["coverTitle"], "coverTitle": r["coverTitle"],
                      "needsReview": r["score"] < HIGH or not r["purchaseDate"],
                      "suggestedImage": "" if kit["image"] else r["image"] or r["candidate"],
                      "duplicate": duplicate(r, store.archive["kits"]), "matched": bool(r["image"])})
    return {"items": items, "count": len(items)}


def edit_row(service, row, fields, grant):
    require(isinstance(fields, dict) and row["stage"] == "pending", "只能修改待确认模型。", 400)
    name = clean(fields.get("name"), 60)
    grade = fields.get("grade")
    scale = str(fields.get("scale") or "")
    require(name and isinstance(grade, str) and grade in auto_import.GRADE_KEYS and
            re.fullmatch(r"1/\d{2,3}|无比例", scale), "请检查名称、等级和比例。", 400)
    quantity = str(fields.get("quantity"))
    require(re.fullmatch("[1-9][0-9]?", quantity), "购买数量应为 1 至 99。", 400)
    price = money(fields.get("price"))
    require(price is not None or fields.get("price") in ("", None), "请检查价格。", 400)
    when = parse_date(fields.get("purchaseDate"))
    first, last = window(grant)
    require((first <= when <= last) if when else not fields.get("purchaseDate") and grant["undated"],
            "请填写授权范围内的购买日期。", 400)
    changed = (name, grade, scale) != (row["name"], row["grade"], row["scale"])
    product = fields.get("product")
    if product:
        entry = next((e for e in service.local_entries if e["id"] == product), None)
        require(entry and (name, grade, scale) == (entry["name"], entry["grade"], entry["scale"]),
                "所选盒绘与当前机体不一致，请重新核对。", 400)
    if changed or product:
        match = recognize(service, {"title": name, "grade": grade, "scale": scale, "productCode": product})
        for key in ("modelCode", "coverTitle", "image", "candidate", "brand", "edition", "line", "productCode"):
            row[key] = (match or {}).get(key, "")
        row["score"] = (match or {}).get("score", 55)
        if product:
            require(match and match.get("image") == entry["image"], "无法匹配这款盒绘。", 400)
    if "image" in fields:
        image = str(fields["image"])
        require(not image or (not changed and image in (row["image"], row["candidate"])) or
                (len(image) < 400_000 and re.fullmatch(r"data:image/(?:jpeg|png|webp);base64,[a-zA-Z0-9+/=]+", image)),
                "请重新匹配或上传压缩后的封面。", 400)
        row.update(image=image, candidate="")
    row.update(name=name, grade=grade, scale=scale, price=price, quantity=int(quantity), purchaseDate=when,
               series=clean(fields.get("series"), 40), reason="已手动修改，请确认", manual=True)


def cookie_name(uid):
    return "order_device_" + digest(uid)[:12]


def cookie_header(handler, uid, token):
    secure = "; Secure" if handler._cookie_secure() else ""
    return {"Set-Cookie": f"{cookie_name(uid)}={token}; Path=/api/; Max-Age={2592000 if token else 0}; HttpOnly; SameSite=Strict{secure}"}


def handle(handler, store, uid, action, write):
    """Authorize before consuming sensitive request bodies. Recheck after expensive work."""
    handler._assert_same_origin()
    require(handler.headers.get("X-Order-Account") == uid, "登录账号已变更，请刷新页面。")
    cookie = SimpleCookie()
    cookie.load(handler.headers.get("Cookie", ""))
    morsel = cookie.get(cookie_name(uid))
    token = morsel.value if morsel else ""
    key = digest(token)
    path = store.archive_path.with_name("orders.json")
    service = handler.catalog
    headers = {}
    extra = {}
    scan = action in ("scan", "classic")
    ticket = handler.headers.get("X-Order-Scan", "")
    source = handler.headers.get("X-Order-Source", "")
    if scan:
        kind = handler.headers.get("Content-Type", "").split(";")[0].lower()
        with store.lock:
            db = state_from(path)
            grant = db["devices"].get(key)
            job = check_job(grant, ticket, source)
            require(source and job["files"] < MAX_FILES, "本批次最多读取 30 个文件。", 400)
            if action == "classic":
                require(source == "images" and grant["frequency"] == "manual")
            if kind in IMAGES:
                require(source in ("images", "folder") and grant["imageUpload"], "未同意将图片发送到本站识别。")
            else:
                require(kind == "application/json" and source in ("files", "mail", "link", "folder", "images"),
                        "不支持该文件类型。", 415)
            job["files"] += 1
            write(path, db)
        if kind in IMAGES:
            require(OCR_SLOTS.acquire(blocking=False), "识别繁忙，请稍后重试。", 429)
            try:
                payload = handler._read_raw_body(10 * 1024 * 1024)
                raw_rows = picture_rows(service, payload, IMAGES[kind])
            except (OSError, ValueError, ocr_import.OcrError, SyntaxError):
                raise OrderError("无法识别图片，请检查图片、清晰度和本站 OCR 引擎。", 422)
            finally:
                OCR_SLOTS.release()
        else:
            data = read_payload(handler, 512_000)
            raw_rows = data.get("items")
            require(isinstance(raw_rows, list) and 1 <= len(raw_rows) <= 200,
                    "每份文件需包含 1 至 200 条订单。", 400)
            raw_rows = [{k: v for k, v in r.items() if not k.startswith("_") and
                         isinstance(v, (int, str, float))} for r in raw_rows if isinstance(r, dict)]
        rows = [recognize(service, r) for r in raw_rows]
    else:
        data = read_payload(handler, 450_000)

    with store.lock:
        db = state_from(path)
        devices = db["devices"]
        grant = devices.get(key)
        if scan:
            job = check_job(grant, ticket, source)
            extra = merge_results(db, grant, job, store, rows, action == "classic")
            if action == "classic":
                extra.update(legacy_items(rows, store))
        elif action == "authorize":
            new = new_grant(data)
            require(grant or len(devices) < 20, "设备数量已达上限，请先撤销不使用的设备。", 409)
            if grant:
                finish(db, grant, True)
                del devices[key]
            token = secrets.token_urlsafe(32)
            devices[digest(token)] = grant = new
            headers = cookie_header(handler, uid, token)
        elif action == "revoke":
            target = data.get("device")
            for k, d in list(devices.items()):
                if target == "all" or target == d["id"]:
                    finish(db, d, True)
                    del devices[k]
            if key not in devices:
                headers = cookie_header(handler, uid, "")
                grant = None
        elif action == "erase":
            require(data.get("confirm") is True)
            for d in devices.values():
                d.pop("job", None)
            db.update(rows={}, history=[])
        elif action == "status":
            pass
        else:
            require(grant)
            if action == "list":
                pass
            elif action == "pause":
                grant["paused"] = data.get("paused") is not False
                finish(db, grant, True)
            elif action == "begin":
                extra["ticket"] = begin(grant, data)
            elif action == "check":
                check_job(grant, ticket, source)
            elif action == "finish":
                job = check_job(grant, ticket, source)
                job["errors"] = max(0, min(MAX_FILES, data["errors"])) if type(data.get("errors")) is int else 0
                finish(db, grant, data.get("aborted") is True)
            elif action in ("confirm", "ignore", "delete", "restore", "edit"):
                ids = data.get("ids")
                require(isinstance(ids, list) and 1 <= len(ids) <= 100 and
                        all(isinstance(i, str) and i in db["rows"] for i in ids), "结果已变更，请刷新后重试。", 409)
                selected = [db["rows"][i] for i in dict.fromkeys(ids)]
                if action == "confirm":
                    require(all(r["stage"] == "pending" for r in selected), "请刷新待确认列表。", 409)
                    extra["added"] = add_kits(store, selected)
                elif action == "edit":
                    require(len(selected) == 1, "每次只能修改一条记录。", 400)
                    edit_row(service, selected[0], data.get("fields"), grant)
                else:
                    for row in selected:
                        if action == "delete":
                            del db["rows"][row["id"]]
                        elif action == "restore":
                            require(row["stage"] == "ignored" and row["orderStatus"] not in ("已取消", "已退款")
                                    and row["category"] == "模型本体" and not row.get("addedAt"), "该项目不能恢复。", 400)
                            row["stage"] = "pending"
                        elif row["stage"] in ("pending", "alert"):
                            row["stage"] = "ignored"
            else:
                raise OrderError("未知订单操作。", 404)
        if action not in ("list", "status", "check"):
            require(sum(len(r["image"]) for r in db["rows"].values()) < 8_000_000,
                    "自定义封面缓存已满，请清理已处理结果。", 413)
            write(path, db)
        result = response(db, grant, store, include=action == "list")
        if action == "list":
            result["catalog"] = [
                {k: e.get(k, "") for k in ("id", "name", "grade", "scale", "series")}
                for e in service.local_entries if e.get("image") and (service.root / e["image"].lstrip("/")).is_file()
            ]
        if extra.get("added"):
            extra["archive"] = store.snapshot()
    handler._send_json({"ok": True, **result, **extra}, headers=headers)
