"""Offline regression tests for OCR, catalogue matching, and box art selection."""
import html
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import auto_import
import kit_match as km
import ocr_import as ocr
from catalog import ALIASES, CatalogService

ROOT = Path(__file__).resolve().parents[1]


def screenshot(*lines):
    return {"lines": [{"text": text, "y": i * 23, "h": 20} for i, text in enumerate(lines)]}


class RecognitionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.service = CatalogService(ROOT, Path(temp.name))
        guard = patch("urllib.request.urlopen", side_effect=AssertionError("unexpected network call"))
        guard.start()
        self.addCleanup(guard.stop)

    def scan(self, *lines):
        return ocr.scan_ocr_data(self.service, screenshot(*lines), offline=True)

    def test_catalog_aliases_reference_existing_box_art(self):
        self.assertGreaterEqual(len(self.service.local_entries), 14)
        for entry in self.service.local_entries:
            for name in [entry["name"], entry["english"], *entry["exactNames"]]:
                with self.subTest(name=name):
                    item = {"name": name, "grade": entry["grade"], "scale": entry["scale"], "offline": True}
                    result = self.service.lookup(item)
                    self.assertEqual(result.get("image"), entry["image"])
                    self.assertTrue((ROOT / entry["image"].lstrip("/")).is_file())

    def test_catalog_names_also_survive_screenshot_cleanup(self):
        for entry in self.service.local_entries:
            for name in {entry["name"], entry["english"], *entry["exactNames"]}:
                with self.subTest(name=name):
                    grade = "" if km.title_grade(name) else entry["grade"]
                    row, = self.scan(f"万代 {grade} {entry['scale']} {name} ×1")
                    self.assertEqual(row["kit"]["image"], entry["image"])

    def test_direct_match_skips_external_queries(self):
        with patch.object(self.service, "_online_lookup") as online, patch.object(
                self.service, "web_name_suggestions") as suggest:
            row, = ocr.scan_ocr_data(self.service, screenshot("HG 1/144 GUNDAM AERIAL REBUILD"))
            self.assertEqual(row["kit"]["image"], "/covers/lib-bandai-240.jpg")
            self.assertFalse(row["needsReview"])
            online.assert_not_called()
            suggest.assert_not_called()

    def test_model_numbers_survive_quantity_cleanup(self):
        for raw, expected in [("RX782", "RX-78-2"), ("ＲＸ－７８－２", "RX-78-2"),
                              ("R X - 78 - 2", "RX-78-2"), ("ZGMF-X20A", "ZGMF-X20A"),
                              ("ZGMF X 10A", "ZGMF-X10A"), ("RX-121-2", "RX-121-2")]:
            with self.subTest(raw=raw):
                parsed = ocr.clean_title(f"万代 ＨＧ １／１４４ {raw} 高达 x2")
                self.assertEqual(parsed, {"name": expected + " 高达", "grade": "HG", "scale": "1/144"})

    def test_split_title_price_and_recommendations(self):
        row, = self.scan("万代 HG 1/144 风灵高达", "品牌 百亿补贴", "（改修型）", "￥129",
                         "实付 ￥109.80", "猜你喜欢", "HGUC 基拉多加")
        self.assertEqual(row["price"], 109.8)
        self.assertEqual(row["kit"]["image"], "/covers/lib-bandai-240.jpg")

    def test_lost_bracket_and_spaced_variant(self):
        self.assertTrue(self.scan("HG 风灵高达(改修型")[0]["matched"])
        row, = self.scan("HGUC RX-121-2 高达 TR-1 海兹尔 2 号机")
        self.assertIn("RX-121-2", row["kit"]["name"])
        self.assertIn("hazel-ii", row["kit"]["image"])

    def test_dedup_keeps_different_grades(self):
        hg, mg = self.scan("HG 风灵高达改修型", "MG 风灵高达改修型", "HG 风灵高达改修型")
        self.assertTrue(hg["kit"]["image"])
        self.assertFalse(mg["kit"]["image"])
        self.assertTrue(mg["needsReview"])

    def test_special_grades_retained(self):
        for token in ["MGEX", "PGU", "MGSD", "FM", "RE/100"]:
            with self.subTest(token=token):
                value = token + " 强袭自由高达"
                self.assertIn(token, ocr.clean_title(value)["name"])
                self.assertIn(token, auto_import.parse_line(value)["name"])

    def test_accessories_and_bundles(self):
        for label in ["水贴", "支架", "空盒", "decals"]:
            self.assertEqual(self.scan(f"万代 HG 风灵高达改修型 {label}"), [])
        row, = self.scan("HG 风灵高达改修型 / HG 飞升自由高达")
        self.assertTrue(row["needsReview"])
        self.assertFalse(row["kit"]["image"])

    def test_missing_grade_requires_confirmation(self):
        row, = self.scan("风灵高达（改修型）")
        self.assertFalse(row["kit"]["image"])
        self.assertTrue(row["suggestedImage"])
        self.assertTrue(row["needsReview"])

    def test_distinct_releases_do_not_share_an_image(self):
        for name in ["HGUC 扎古II F2 联邦军", "HGUC 扎古II F2", "HGUC 海兹尔1号机",
                     "HGUC 基拉多加透明版", "HG 风灵高达", "HG 自由高达", "RG RX-93 ν高达",
                     "HG 1/100 风灵高达改修型", "HGUC 杰刚", "RG 独角兽高达", "MG Ez8"]:
            with self.subTest(name=name):
                r = self.service.lookup({"name": name, "offline": True})
                self.assertEqual(r["status"], "not_found")
        normal, custom = self.scan("HGUC 基拉多加", "HGUC 雷兹专用基拉多加")
        self.assertNotEqual(normal["kit"]["image"], custom["kit"]["image"])
        self.assertIn("rezin", custom["kit"]["image"])

    def test_translations_and_normalized_codes(self):
        for name, title in [("元祖高达", "HGUC RX-78-2 Gundam"), ("基拉·多加", "HGUC Geara Doga"),
                            ("强袭自由高达", "HGCE ZGMF-X20A Strike Freedom Gundam"),
                            ("飞升自由高达", "HGCE Rising Freedom Gundam"), ("海牛", "RG Hi-ν Gundam")]:
            with self.subTest(name=name):
                self.assertGreater(km.identity_score(name, title, ALIASES), 0)

    def test_name_grade_scale_and_variant_conflicts(self):
        for name, title in [
            ("HG 1/144 高达", "HG 1/144 高达"), ("自由高达", "HG 强袭自由高达"),
            ("强袭自由", "HG 非凡强袭自由"), ("风灵高达", "HG Gundam Aerial Rebuild"),
            ("ZGMF-X20A 自由高达", "HG ZGMF-X10A 自由高达"), ("扎古II F2 吉翁军", "HG 扎古II F2 联邦军"),
            ("RX-78-2 高达 Ver.2.0", "HG RX-78-2 高达 Ver.3.0"), ("牛高达", "HG 牛高达 卡版"),
            ("自由高达", "MG 自由高达"), ("自由高达", "HG 1/100 自由高达"), ("牛高达", "HG 海牛"),
            ("自由高达", "HG 1/144 自由高达 1/100"), ("高达卡版", "HG RX-78-2 高达卡版"),
            ("自由高达", "HG 自由高达 水贴"), ("自由高达", "HG MG 自由高达"),
        ]:
            with self.subTest(name=name, title=title):
                self.assertFalse(self.service._cover_score(name, title, "HG", "1/144"))
        self.assertFalse(self.service._cover_score("强袭自由", "MGEX 强袭自由", "MG", "1/100"))

    def test_shortened_search_must_preserve_variant(self):
        with patch.object(self.service, "lookup", return_value={
                "name": "风灵高达", "status": "matched", "image": "/covers/base.jpg", "grade": "HG"}):
            self.assertIsNone(ocr.lookup_name(self.service, ["风灵高达"], "HG", "1/144", "风灵高达改修型"))

    def test_mismatched_detail_page_is_not_downloaded(self):
        card = [("1", "HGCE 1/144 自由高达", "https://example.org/card.jpg")]
        with patch.object(self.service, "_fetch_text", return_value="cards"), \
             patch.object(self.service, "_parse_bandai_cards", return_value=card), \
             patch.object(self.service, "_fetch_bandai_detail", return_value={"title": "HGCE 强袭自由高达"}), \
             patch.object(self.service, "_download_cover") as download:
            self.assertIsNone(self.service._lookup_bandai_hobby("自由高达", "HG", "1/144"))
            download.assert_not_called()

    def test_product_gallery_prefers_labelled_packaging(self):
        header = '<h1 class="p-heading__h1-product">HG 自由高达</h1>'
        art = '<a data-fancybox="gallery" href="/1.jpg"><img alt="盒绘"></a>'
        photo = '<a data-fancybox="gallery" href="/2.jpg"><img alt="实拍"></a>'
        detail = self.service._parse_bandai_detail(header + art + photo)
        self.assertTrue(detail["imageUrl"].endswith("/1.jpg"))
        self.assertTrue(detail["boxArt"])
        self.assertFalse(self.service._parse_bandai_detail(header + photo)["boxArt"])

    def test_image_search_keeps_each_title_on_its_own_tile(self):
        tiles = [{"murl": "https://example.org/1.jpg"}, {"t": "HG 自由高达", "murl": "https://example.org/2.jpg"}]
        page = "".join('<a m="' + html.escape(json.dumps(t)) + '"></a>' for t in tiles)
        result, = self.service._parse_bing_images(page)
        self.assertEqual(result["url"], tiles[1]["murl"])
        self.assertEqual(result["title"], tiles[1]["t"])

    def test_web_search_checks_identity_before_download(self):
        wrong = [{"title": "HG 1/144 强袭自由高达", "url": "https://example.org/1.jpg"}]
        with patch.object(self.service, "_web_image_candidates", return_value=wrong), \
             patch.object(self.service, "_download_cover") as download:
            self.assertIsNone(self.service._fallback_web_cover("自由高达", "HG", "1/144"))
            download.assert_not_called()

    def test_verified_hangar_art_beats_unlabelled_photo(self):
        official = {"image": "/covers/photo.jpg", "reviewCover": True}
        meta = {"slug": "hg-freedom", "name": "HG Freedom Gundam", "grade": "HG",
                "scale": "1/144", "image": "https://example.org/box-art-1024.jpg"}
        with patch.object(self.service, "_lookup_bandai_hobby", return_value=official), \
             patch.object(self.service, "_search_gunpla_hangar", return_value=["hg-freedom"]), \
             patch.object(self.service, "_fetch_gunpla_kit", return_value=meta), \
             patch.object(self.service, "_download_cover", return_value="/covers/box.jpg"):
            result = self.service.lookup({"name": "自由高达", "grade": "HG", "scale": "1/144"})
            self.assertEqual(result["image"], "/covers/box.jpg")

    def test_78dm_candidate_is_not_overwritten_by_image_search(self):
        cards = [("HG 1/144 自由高达", "https://example.org/1.jpg", "1")]
        with patch.object(self.service, "_lookup_bandai_hobby", return_value=None), \
             patch.object(self.service, "_search_gunpla_hangar", return_value=[]), \
             patch.object(self.service, "_fetch_text", return_value="cards"), \
             patch.object(self.service, "_parse_78dm_cards", return_value=cards), \
             patch.object(self.service, "_download_cover", return_value="/covers/1.jpg"), \
             patch.object(self.service, "_fallback_web_cover") as web:
            result = self.service.lookup({"name": "自由高达", "grade": "HG"})
            self.assertEqual(result["suggestedImage"], "/covers/1.jpg")
            self.assertFalse(result["image"])
            web.assert_not_called()

    def test_cached_images_are_bound_to_their_source_url(self):
        with tempfile.TemporaryDirectory() as folder:
            service = CatalogService(Path(folder), Path(folder))
            response = MagicMock()
            response.headers = {"Content-Type": "image/jpeg"}
            response.read.side_effect = [b"\xff\xd8\xfffirst", b"\xff\xd8\xffsecond", b"<html>"]
            with patch.object(service, "_safe_image_url", return_value=True), \
                 patch("urllib.request.urlopen") as open_url:
                open_url.return_value.__enter__.return_value = response
                first = service._download_cover("https://example.org/1.jpg", "kit")
                second = service._download_cover("https://example.org/2.jpg", "kit")
                self.assertTrue(first and second)
                self.assertNotEqual(first, second)
                self.assertEqual(service._download_cover("https://example.org/1.jpg", "kit"), first)
                self.assertFalse(service._download_cover("https://example.org/3.jpg", "kit"))
                self.assertEqual(open_url.call_count, 3)

    def test_unverified_image_is_never_applied_from_cache(self):
        result = {"status": "matched", "name": "HG 自由高达", "reviewCover": True,
                  "image": self.service.local_entries[0]["image"]}
        with patch.object(self.service, "_online_lookup", return_value=result) as online:
            for _ in range(2):
                item = self.service.lookup({"name": "自由高达", "grade": "HG"})
                self.assertFalse(item["image"])
                self.assertEqual(item["suggestedImage"], result["image"])
            online.assert_called_once()


if __name__ == "__main__":
    unittest.main()
