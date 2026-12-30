"""Order permissions, extraction and archive integration. No production data or network."""
from datetime import date, timedelta
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from catalog import CatalogService
import order_recognition as recognition
import orders
from serve import ArchiveStore, write_json_atomic

ROOT = Path(__file__).resolve().parents[1]
TODAY = orders.now()[:10]
ITEM = {"title": "万代 HG 1/144 风灵高达改修型", "date": TODAY, "quantity": 2,
        "price": 130.01, "status": "已签收", "orderRef": "a" * 64}
SCOPE = {"scope": "current", "device": "desktop", "sources": ["files", "images"], "period": "30",
         "frequency": "manual", "agree": True}


class Device:
    def __init__(self, store, catalog):
        self.store = store
        self.catalog = catalog
        self.cookie = ""
        self.uid = "test-account"
        self.ticket = ""
        self.source = ""

    def _assert_same_origin(self):
        pass

    def _cookie_secure(self):
        return True

    def _read_raw_body(self, limit):
        self.read = True
        return self.payload

    def _send_json(self, result, headers):
        self.result = result
        if "Set-Cookie" in headers:
            self.cookie = headers["Set-Cookie"].split(";")[0]

    def call(self, action, payload=None):
        self.read = False
        self.headers = {"Cookie": self.cookie, "X-Order-Account": self.uid,
                        "Content-Type": "image/png" if isinstance(payload, bytes) else "application/json",
                        "X-Order-Source": self.source, "X-Order-Scan": self.ticket}
        self.payload = payload if isinstance(payload, bytes) else json.dumps(payload or {}).encode()
        orders.handle(self, self.store, self.uid, action, write_json_atomic)
        return self.result

    def authorize(self, **fields):
        return self.call("authorize", {**SCOPE, **fields})["grant"]

    def begin(self, source="files", automatic=False):
        self.source = source
        self.ticket = self.call("begin", {"source": source, "automatic": automatic})["ticket"]

    def scan(self, *items):
        return self.call("scan", {"items": list(items)})

    def rows(self):
        return self.call("list")["rows"]


class OrderTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name)
        self.archive = ArchiveStore(self.path / "archive.json")
        self.service = CatalogService(ROOT, self.path)
        self.a = Device(self.archive, self.service)
        self.b = Device(self.archive, self.service)
        network = patch("urllib.request.urlopen", side_effect=AssertionError("unexpected network"))
        network.start()
        self.addCleanup(network.stop)

    def test_no_consent_never_reads_files_or_runs_ocr(self):
        self.assertIsNone(self.a.call("status")["grant"])
        for args in ({"agree": False}, {"sources": []}, {"scope": "mobile"}, {"sources": ["platform"]}):
            with self.assertRaises(orders.OrderError):
                self.a.authorize(**args)
        with patch.object(orders, "picture_rows") as engine:
            for action in ["scan", "classic"]:
                with self.assertRaises(orders.OrderError):
                    self.a.call(action, b"sensitive")
                self.assertFalse(self.a.read)
            engine.assert_not_called()
        self.assertFalse((self.path / "orders.json").exists())

    def test_grant_scope_and_image_consent_checked_before_read(self):
        self.a.authorize()
        with self.assertRaises(orders.OrderError):
            self.a.begin("mail")
        self.a.begin("images")
        with self.assertRaises(orders.OrderError):
            self.a.call("scan", b"sensitive")
        self.assertFalse(self.a.read)
        self.a.source = "files"
        with self.assertRaises(orders.OrderError):
            self.a.scan(ITEM)
        self.assertFalse(self.a.read)

    def test_independent_grants_and_shared_inbox(self):
        self.a.authorize(scope="all")
        self.a.begin()
        self.a.scan(ITEM)
        self.a.call("finish")
        self.assertIsNone(self.b.call("status")["grant"])
        with self.assertRaises(orders.OrderError):
            self.b.rows()
        self.b.authorize(device="mobile", sources=["files"])
        self.assertEqual(self.a.rows(), self.b.rows())
        self.assertEqual(self.b.call("list")["history"][0]["found"], 1)
        with self.assertRaises(orders.OrderError):
            self.b.begin("images")
        self.b.call("revoke", {"device": "all"})
        with self.assertRaises(orders.OrderError):
            self.a.rows()

    def test_remote_revocation_while_ocr_is_running_discards_result(self):
        first = self.a.authorize(imageUpload=True, autoAdd=True)
        self.a.begin("images")

        def revoke(*args):
            self.b.call("revoke", {"device": first["id"]})
            return [ITEM]

        with patch.object(orders, "picture_rows", side_effect=revoke), self.assertRaises(orders.OrderError):
            self.a.call("scan", b"test")
        self.assertEqual(self.archive.kit_count(), 0)
        self.assertEqual(self.b.call("status")["count"], 0)

    def test_pause_and_reauthorization_cancel_old_jobs(self):
        self.a.authorize()
        self.a.begin()
        self.a.call("pause", {"paused": True})
        with self.assertRaises(orders.OrderError):
            self.a.scan(ITEM)
        self.a.call("pause", {"paused": False})
        self.a.begin()
        old = self.a.cookie
        self.a.authorize()
        self.b.cookie = old
        with self.assertRaises(orders.OrderError):
            self.b.rows()

    def test_one_batch_grant_and_schedule(self):
        self.a.authorize(frequency="once")
        self.a.begin()
        self.a.scan(ITEM)
        self.a.call("finish")
        with self.assertRaises(orders.OrderError):
            self.a.begin()
        with self.assertRaises(orders.OrderError):
            self.a.authorize(frequency="weekly")
        self.a.authorize(frequency="daily", sources=["folder"], undated=True)
        self.a.begin("folder", True)
        self.assertEqual(self.a.scan({**ITEM, "date": ""})["skipped"], 1)
        self.a.call("finish")
        with self.assertRaises(orders.OrderError):
            self.a.begin("folder", True)

    def test_inclusive_calendar_dates(self):
        for period, first in [("7", "2024-02-23"), ("30", "2024-01-31"), ("90", "2023-12-02"),
                              ("half", "2023-08-29"), ("year", "2023-02-28")]:
            self.assertEqual(orders.window({"period": period}, date(2024, 2, 29)), (first, "2024-02-29"))
        self.a.authorize(**{"period": "custom", "from": TODAY, "to": TODAY})
        self.a.begin()
        older = (date.fromisoformat(TODAY) - timedelta(days=1)).isoformat()
        self.assertEqual(self.a.scan(ITEM, {**ITEM, "date": older}, {**ITEM, "date": ""})["skipped"], 2)

    def test_manual_confirmation_quantity_and_retries(self):
        self.a.authorize()
        self.a.begin()
        result = self.a.scan(ITEM, ITEM)
        self.assertEqual(result["duplicates"], 1)
        self.assertFalse(self.archive.snapshot()["kits"])
        self.assertEqual(self.a.call("confirm", {"ids": result["ids"] * 2})["added"], 2)
        self.assertEqual(sorted(k["price"] for k in self.archive.snapshot()["kits"]), [65, 65.01])
        with self.assertRaises(orders.OrderError):
            self.a.call("confirm", {"ids": result["ids"]})
        self.a.call("erase", {"confirm": True})
        self.assertFalse(self.a.rows())
        self.assertFalse(self.a.call("list")["history"])
        self.assertEqual(len(self.archive.snapshot()["kits"]), 2)

    def test_safety_for_auto_add_and_repeat_purchases(self):
        self.a.authorize(autoAdd=True)
        self.a.begin()
        result = self.a.scan(ITEM)
        self.assertEqual(result["added"], 2)
        for i, change in enumerate([{"orderRef": ""}, {"status": "预售"}, {"status": "已取消"},
                                    {"status": "已退款"}, {"title": "HG 牛高达"}, {"status": "未知"}]):
            r = {**ITEM, "orderRef": str(i) * 64, "title": "HG 1/144 飞升自由高达", **change}
            self.assertEqual(self.a.scan(r)["added"], 0)
        ids = self.a.scan({**ITEM, "orderRef": "d" * 64})["ids"]
        self.assertTrue(self.a.rows()[0]["duplicate"])
        self.assertEqual(self.a.call("confirm", {"ids": ids})["added"], 2)

    def test_refund_preserves_manual_status_notes_and_cover(self):
        self.a.authorize(autoAdd=True)
        self.a.begin()
        self.a.scan(ITEM)
        kit = self.archive.snapshot()["kits"][0]
        kit.update(status="building", notes="保留", image="/covers/manual.jpg")
        self.archive.update(kit["id"], kit)
        before = self.archive.snapshot()
        self.a.scan({**ITEM, "status": "已退款", "price": 0})
        self.assertEqual(self.a.rows()[0]["stage"], "alert")
        self.assertEqual(before, self.archive.snapshot())

    def test_modify_ignore_restore_and_delete(self):
        self.a.authorize()
        self.a.begin()
        ids = self.a.scan(ITEM)["ids"]
        self.a.call("edit", {"ids": ids, "fields": {"name": "牛高达 Ver.Ka", "grade": "MG", "scale": "1/100",
                                                         "purchaseDate": TODAY, "quantity": 1, "price": 77}})
        self.assertFalse(self.a.rows()[0]["image"])
        for op, expected in [("ignore", "ignored"), ("restore", "pending")]:
            self.a.call(op, {"ids": ids})
            self.assertEqual(self.a.rows()[0]["stage"], expected)
        self.a.call("delete", {"ids": ids})
        self.assertFalse(self.a.rows())

    def test_other_goods_accessories_and_order_states(self):
        self.assertIsNone(recognition.recognize(self.service, {"title": "手机壳 高达"}))
        for label in ["水贴", "工具", "颜料", "展示支架", "扩展配件"]:
            item = recognition.recognize(self.service, {"title": "万代 高达模型 " + label})
            self.assertEqual((item["category"], item["stage"]), (label, "ignored"))
        for value, label in [("已付款未发货", "待发货"), ("已发货", "运输中"), ("交易成功", "已购入"),
                             ("预售", "预订中"), ("已取消", "忽略"), ("已退款", "确认是否移除")]:
            self.assertEqual(recognition.recognize(self.service, {**ITEM, "status": value})["suggestion"], label)

    def test_code_and_grade_priority(self):
        official = recognition.recognize(self.service, {"title": "万代模型", "productCode": "bandai:240"})
        self.assertEqual(official["image"], "/covers/lib-bandai-240.jpg")
        self.assertEqual(official["modelCode"], "XVX-016RN")
        for title in ["RG 牛高达", "MG 牛高达 Ver.Ka", "HG 牛高达", "HG 1/144 风灵高达透明版",
                      "HG 1/144 风灵高达", "HG 1/144 飞升自由高达"]:
            result = recognition.recognize(self.service, {"title": title, "productCode": "bandai:240"})
            self.assertFalse(result["image"], title)

    def test_ocr_cleanup_and_redaction(self):
        texts = ["交易成功", "商品名称:万代 HG 1/144 风灵高达改修型", "×2", "￥120", "订单编号:123456789012",
                 "收件人:张三 13300000000", "收货地址:某小区", "下单时间:" + TODAY + " 15:00", "实付:￥99.80"]
        data = {"lines": [{"text": v, "y": 22 * i, "h": 20} for i, v in enumerate(texts)]}
        self.a.authorize(imageUpload=True)
        self.a.begin("images")
        with patch.object(recognition, "visual_scores", return_value={}), \
             patch.object(recognition.ocr, "run_ocr", return_value=data) as engine:
            self.a.call("scan", b"temporary image")
            self.assertFalse(engine.call_args.args[0].exists())
        item, = self.a.rows()
        self.assertEqual((item["price"], item["quantity"], item["score"]), (99.80, 2, 97))
        saved = (self.path / "orders.json").read_text(encoding="utf-8")
        for term in ("123456789012", "张三", "13300000000", "某小区", "temporary image"):
            self.assertNotIn(term, saved)
        same = {**ITEM, "orderRef": recognition.digest("123456789012")}
        self.assertEqual(self.a.scan(same)["duplicates"], 1)

    def test_visual_matching_on_repository_covers(self):
        try:
            import PIL  # noqa: F401
        except ImportError:
            self.skipTest("Pillow is optional")
        for entry in self.service.local_entries:
            payload = (ROOT / entry["image"].lstrip("/")).read_bytes()
            scores = recognition.visual_scores(self.service, payload)
            self.assertEqual(max(scores, key=scores.get), entry["id"])
            self.assertEqual(scores[entry["id"]], 100)


if __name__ == "__main__":
    unittest.main()
