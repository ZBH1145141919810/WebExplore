"""Online Gunpla metadata lookup.

The first priority is a small built-in catalog of the owner's kits (fast,
offline). Unknown kits are looked up on the official Bandai Hobby China site
first: its keyword search and product detail pages provide the official box
art, series, grade and scale. Gunpla Hangar is used as a secondary source and
78dm as a cover-only fallback. If those fail, Baidu/Bing image search is used
as a whole-web cover fallback (official domains are preferred and labelled).
Chinese names are mapped through an alias table before searching.

Only public HTTP hosts are contacted; downloaded covers are limited in size and
must contain real JPEG/PNG/WebP image bytes. Baidu search suggestions are used
to expand OCR name candidates before official/Hangar lookup. Results and covers
are cached locally. This module is deliberately dependency-free.
"""
from __future__ import annotations

import hashlib
import html
import ipaddress
import json
import mimetypes
import re
import socket
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

GUNPLA_HANGAR = "https://gunplahangar.com"
SEARCH_78DM = "https://www.78dm.net/search/1/1.html"
BANDAI_HOBBY = "https://www.bandaihobbysite.cn"
BING_IMAGES = "https://www.bing.com/images/search"
BAIDU_IMAGES = "https://image.baidu.com/search/acjson"
BAIDU_SUGGEST = "https://www.baidu.com/sugrec"
USER_AGENT = "GunplaArchive/3.2 (personal collection catalog lookup)"
FETCH_TIMEOUT = 12
MAX_REMOTE_IMAGE_BYTES = 8 * 1024 * 1024
MAX_LOOKUP_ITEMS = 20
CACHE_TTL_SECONDS = 90 * 24 * 60 * 60
CATALOG_CACHE_VERSION = "variant-2026-12-04"

OFFICIAL_IMAGE_DOMAINS = (
    "bandai-hobby.net",
    "bandai.co.jp",
    "bandaihobbysite.cn",
    "gundam.info",
    "p-bandai.jp",
)

ALLOWED_IMAGE_HOSTS = {
    "gunplahangar.com",
    "static.wikia.nocookie.net",
    "bbs-attachment-cdn.78dm.net",
    "staticcdn.bandaihobbysite.cn",
}


def _image_extension(data: bytes, content_type: str) -> str:
    """只接受真实图片内容，避免把 HTML/错误页保存成封面。"""
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    if content_type in {"image/jpeg", "image/jpg"}:
        return ".jpg"
    if content_type == "image/png":
        return ".png"
    if content_type == "image/webp":
        return ".webp"
    return ""

SERIES_CN = {
    "Mobile Suit Gundam: Char's Counterattack": "机动战士高达 逆袭的夏亚",
    "Mobile Suit Gundam 0083: Stardust Memory": "机动战士高达0083 星尘的回忆",
    "Mobile Suit Gundam: The 08th MS Team": "机动战士高达 第08MS小队",
    "Advance of Zeta": "ADVANCE OF Z 在提坦斯的旗帜下",
    "Advance of Zeta: The Flag of Titans": "ADVANCE OF Z 在提坦斯的旗帜下",
    "Mobile Suit Gundam": "机动战士高达",
    "Mobile Suit Gundam 0079": "机动战士高达",
    "Mobile Suit Gundam Z": "机动战士Z高达",
    "Mobile Suit Zeta Gundam": "机动战士Z高达",
    "Mobile Suit Gundam ZZ": "机动战士高达ZZ",
    "Mobile Suit Gundam: Char's Counterattack - Beltorchika's Children": "机动战士高达 逆袭的夏亚 贝托蒂嘉的子嗣",
    "Mobile Suit Gundam Unicorn": "机动战士高达UC",
    "Mobile Suit Gundam Narrative": "机动战士高达NT",
    "Mobile Suit Gundam Hathaway": "机动战士高达 闪光的哈萨维",
    "Mobile Suit Gundam F91": "机动战士高达F91",
    "Mobile Suit Victory Gundam": "机动战士V高达",
    "Mobile Suit Gundam Wing": "新机动战记高达W",
    "After Colony": "新机动战记高达W",
    "Mobile Suit Gundam SEED": "机动战士高达SEED",
    "Mobile Suit Gundam SEED Destiny": "机动战士高达SEED DESTINY",
    "Cosmic Era": "机动战士高达SEED",
    "Mobile Suit Gundam 00": "机动战士高达00",
    "Anno Domini": "机动战士高达00",
    "Mobile Suit Gundam AGE": "机动战士高达AGE",
    "Mobile Suit Gundam: Iron-Blooded Orphans": "机动战士高达 铁血的奥尔芬斯",
    "Post Disaster": "机动战士高达 铁血的奥尔芬斯",
    "Mobile Suit Gundam: The Witch from Mercury": "机动战士高达 水星的魔女",
    "Ad Stella": "机动战士高达 水星的魔女",
    "Gundam Build Fighters": "高达创战者",
    "Gundam Build Divers": "高达创形者",
    "Gundam Reconguista in G": "高达 G之复国运动",
    "Turn A Gundam": "∀高达",
    "Mobile Suit Gundam Thunderbolt": "机动战士高达 雷霆宙域",
    "Mobile Suit Gundam: Twilight Axis": "机动战士高达 暮光的阿克西斯",
    "Gundam Sentinel": "高达哨兵",
    "Mobile Suit Gundam: The Origin": "机动战士高达 THE ORIGIN",
    "Mobile Suit Gundam SEED Astray": "机动战士高达SEED ASTRAY",
    "Gundam Wing: Endless Waltz": "新机动战记高达W 无尽的华尔兹",
}

# Longer Chinese names must come before shorter ones so that e.g.
# 强袭自由 is not split into 强袭 + 自由.
ALIASES = [
    ("强袭自由", "Strike Freedom"),
    ("无限正义", "Infinite Justice"),
    ("强袭自由高达", "Strike Freedom"),
    ("自由高达", "Freedom"),
    ("正义高达", "Justice"),
    ("命运高达", "Destiny"),
    ("传说高达", "Legend"),
    ("脉冲高达", "Impulse"),
    ("强袭高达", "Strike"),
    ("异端高达", "Astray"),
    ("红异端", "Astray Red Frame"),
    ("蓝异端", "Astray Blue Frame"),
    ("金异端", "Astray Gold Frame"),
    ("能天使", "Exia"),
    ("力天使", "Dynames"),
    ("主天使", "Kyrios"),
    ("德天使", "Virtue"),
    ("炽天使", "Seravee"),
    ("智天使", "Cherudim"),
    ("堕天使", "Arios"),
    ("妖天使", "Harute"),
    ("狱天使", "Zabanya"),
    ("00高达", "00 Gundam"),
    ("00 Raiser", "00 Raiser"),
    ("量子型00", "00 Qan[T]"),
    ("独角兽", "Unicorn"),
    ("报丧女妖", "Banshee"),
    ("菲尼克斯", "Phenex"),
    ("新安洲", "Sinanju"),
    ("沙扎比", "Sazabi"),
    ("牛高达", "Nu Gundam"),
    ("海牛", "Hi-Nu Gundam"),
    ("夜莺", "Nightingale"),
    ("灵格斯", "Re-GZ"),
    ("杰刚", "Jegan"),
    ("基拉多加", "Geara Doga"),
    ("基拉德卡", "Geara Doga"),
    ("乍得·多加", "Jagd Doga"),
    ("乍得多加", "Jagd Doga"),
    ("基拉·祖鲁", "Geara Zulu"),
    ("基拉祖鲁", "Geara Zulu"),
    ("扎古", "Zaku"),
    ("渣古", "Zaku"),
    ("大魔", "Dom"),
    ("勇士", "Gelgoog"),
    ("吉姆", "GM"),
    ("百式", "Hyaku Shiki"),
    ("蝶影卡碧尼巴比隆", "Qubeley Papillon"),
    ("蝶影卡碧尼", "Qubeley Papillon"),
    ("卡碧尼巴比隆", "Qubeley Papillon"),
    ("巴比隆", "Papillon"),
    ("卡碧尼", "Qubeley"),
    ("铁奥", "The O"),
    ("帕拉丝", "Palace Athene"),
    ("梅萨拉", "Messala"),
    ("汉布拉比", "Hambrabi"),
    ("加普兰", "Gaplant"),
    ("拜亚兰", "Byarlant"),
    ("马拉赛", "Marasai"),
    ("巴扎姆", "Barzam"),
    ("高扎古", "Hi-Zack"),
    ("镇暴型吉姆", "GM Quel"),
    ("特装型吉姆", "GM Custom"),
    ("元祖高达", "RX-78-2 Gundam"),
    ("元祖", "RX-78-2 Gundam"),
    ("马克兔", "Gundam Mk-II"),
    ("Mk-II", "Gundam Mk-II"),
    ("Z高达", "Zeta Gundam"),
    ("ZZ高达", "Double Zeta Gundam"),
    ("飞翼零式", "Wing Gundam Zero"),
    ("飞翼", "Wing Gundam"),
    ("地狱死神", "Deathscythe"),
    ("死神", "Deathscythe"),
    ("重装", "Heavyarms"),
    ("沙漠", "Sandrock"),
    ("神龙", "Shenlong"),
    ("托鲁基斯", "Tallgeese"),
    ("艾比安", "Epyon"),
    ("巴巴托斯", "Barbatos"),
    ("格雷兹", "Graze"),
    ("锡蒙利", "Kimaris"),
    ("古辛", "Gusion"),
    ("佛劳洛斯", "Flauros"),
    ("维达尔", "Vidar"),
    ("巴耶力", "Bael"),
    ("风灵", "Aerial"),
    ("异灵", "Calibarn"),
    ("达利尔巴尔德", "Darilbalde"),
    ("恶魔审判者", "Michaelis"),
    ("施瓦尔贝特", "Schwarzette"),
    ("海兹尔", "Hazel"),
    ("黑兹尔", "Hazel"),
    ("伍德沃特", "Woundwort"),
    ("TR-1", "TR-1"),
    ("TR-6", "TR-6"),
    ("Ez-8", "Ez-8"),
    ("EZ8", "Ez-8"),
    ("Ez8", "Ez-8"),
    ("陆战型高达", "RX-79[G] Gundam"),
    ("陆战高达", "RX-79[G] Gundam"),
    ("铁球", "Ball"),
    ("龟霸", "Acguy"),
    ("魔蟹", "Z'Gok"),
    ("战蟹", "Gogg"),
    ("高战蟹", "Hygogg"),
    ("京宝梵", "Kampfer"),
    ("肯普法", "Kampfer"),
    ("亚克", "Alex"),
    ("NT-1", "Alex"),
    ("ν高达", "Nu Gundam"),
    ("Hi-ν", "Hi-Nu Gundam"),
]

VARIANTS = [
    ("雷兹", "Rezin"),
    ("雷将", "Rezin"),
    ("列兹", "Rezin"),
    ("吉翁", "Zeon"),
    ("吉分", "Zeon"),
    ("自护", "Zeon"),
    ("联邦", "EFSF"),
    ("卡版", "Ver.Ka"),
    ("Ver.Ka", "Ver.Ka"),
    ("全装甲", "Full Armor"),
    ("全装备", "Full Armor"),
    ("2号机", "II"),
    ("二号机", "II"),
    ("特装型", "Custom"),
    ("透明版", "Clear"),
    ("电镀版", "Plated"),
    ("限定版", "Limited"),
]

NOISE_CN = re.compile(
    r"万代|BANDAI|模型|拼装|现货|全新|正品|品牌|系列|官方|手办|玩具|盒损|"
    r"发前|拍下|包邮|免运费|百亿补贴|拼多多|闲鱼|高达模型|"
    r"HGUC|HGCE|HGBF|HGTWFM|HGIBO|MEGA|RG|MG|PG|EG|SD|FM|1/\d+",
    re.IGNORECASE,
)
ACCESSORY_WORDS = re.compile(
    r"水贴|贴纸|支架|工具|油漆|喷笔|清洗|改件|武器包|特效|配件|展示|台座|"
    r"收纳|补土|刻线|灯组|电池|说明书|地台|action base",
    re.IGNORECASE,
)
EXTRA_VARIANT_WORDS = (
    "rebuild", "custom", "ver.ka", "ver ka", "ii", "f2", "zeon", "efsf",
    "clear", "expansion", "effect", "option", "parts", "set", "limited",
    "p-bandai", "premium", "titan", "final", "special", "papillon",
)

VARIANT_QUERY_TERMS = (
    "papillon", "zero", "ew", "custom", "ver.ka", "ver ka", "ii", "f2",
    "clear", "final", "special", "titan", "rebuild", "full armor",
    "zeon", "efsf",
)


def _normalize_grade(value: object) -> str:
    upper = str(value or "").upper()
    if not upper:
        return ""
    if upper.startswith("MEGA"):
        return "MEGA"
    if upper.startswith("HG"):
        return "HG"
    if upper.startswith("RG"):
        return "RG"
    if upper.startswith("MG"):
        return "MG"
    if upper.startswith("PG"):
        return "PG"
    if upper.startswith("EG"):
        return "EG"
    if upper.startswith("SD"):
        return "SD"
    if "FULL MECHANICS" in upper or upper.startswith("FM"):
        return "OTHER"
    return "OTHER"


def _infer_scale(grade: str) -> str:
    return {
        "MG": "1/100",
        "PG": "1/60",
        "MEGA": "1/48",
        "SD": "无比例",
    }.get(grade, "1/144")


def _translate_series(value: object) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    if text in SERIES_CN:
        return SERIES_CN[text]
    lower = text.lower()
    for key, translated in SERIES_CN.items():
        if key.lower() == lower:
            return translated
    patterns = [
        (r"char'?s counterattack", "机动战士高达 逆袭的夏亚"),
        (r"0083|stardust memory", "机动战士高达0083 星尘的回忆"),
        (r"08th ms team|08ms", "机动战士高达 第08MS小队"),
        (r"advance of z|flag of titans", "ADVANCE OF Z 在提坦斯的旗帜下"),
        (r"unicorn", "机动战士高达UC"),
        (r"hathaway|闪光的哈萨维", "机动战士高达 闪光的哈萨维"),
        (r"iron[- ]blooded| orphans", "机动战士高达 铁血的奥尔芬斯"),
        (r"witch from mercury|ad stella", "机动战士高达 水星的魔女"),
        (r"seed destiny", "机动战士高达SEED DESTINY"),
        (r"seed|cosmic era", "机动战士高达SEED"),
        (r"\b00\b|anno domini", "机动战士高达00"),
        (r"zeta|z gundam", "机动战士Z高达"),
        (r"\bzz\b|double zeta", "机动战士高达ZZ"),
        (r"wing|after colony", "新机动战记高达W"),
        (r"turn a", "∀高达"),
        (r"thunderbolt", "机动战士高达 雷霆宙域"),
        (r"f91", "机动战士高达F91"),
        (r"victory", "机动战士V高达"),
        (r"build fighters", "高达创战者"),
        (r"build divers", "高达创形者"),
        (r"gundam x", "机动新世纪高达X"),
        (r"g gundam", "机动武斗传G高达"),
    ]
    for pattern, translated in patterns:
        if re.search(pattern, lower, re.IGNORECASE):
            return translated
    return text


SERIES_BY_MS = [
    (r"蝶影卡碧尼|卡碧尼巴比隆|qubeley papillon|papillon", "高达创战者"),
    (r"卡碧尼|qubeley", "机动战士Z高达"),
    (r"沙扎比|sazabi|牛高达|nu gundam|海牛|hi-nu|夜莺|nightingale|基拉多加|geara doga|杰刚|jegan|灵格斯|re-gz|乍得|jagd doga|基拉祖鲁|geara zulu", "机动战士高达 逆袭的夏亚"),
    (r"扎古.*f2|zaku.*f2", "机动战士高达0083 星尘的回忆"),
    (r"ez-?8|ez8|陆战|ground gundam|第08", "机动战士高达 第08MS小队"),
    (r"海兹尔|hazel|tr-?1|tr-?6|伍德沃特|woundwort", "ADVANCE OF Z 在提坦斯的旗帜下"),
    (r"独角兽|unicorn|报丧女妖|banshee|新安洲|sinanju|菲尼克斯|phenex", "机动战士高达UC"),
    (r"风灵|aerial|异灵|calibarn|达利尔巴尔德|darilbalde", "机动战士高达 水星的魔女"),
    (r"巴巴托斯|barbatos|格雷兹|graze|锡蒙利|kimaris", "机动战士高达 铁血的奥尔芬斯"),
    (r"能天使|exia|力天使|dynames|00|qan\[t\]", "机动战士高达00"),
    (r"强袭自由|strike freedom|无限正义|infinite justice|自由高达|freedom|正义高达|justice|命运|destiny|脉冲|impulse", "机动战士高达SEED DESTINY"),
    (r"强袭|strike|异端|astray|神盾|aegis|暴风|buster|决战|duel", "机动战士高达SEED"),
]


class CatalogService:
    def __init__(self, root: Path, data_dir: Path) -> None:
        self.root = Path(root)
        self.data_dir = Path(data_dir)
        self.cover_dir = self.root / "covers"
        self.cover_dir.mkdir(parents=True, exist_ok=True)
        self.cache_path = self.data_dir / "catalog-cache.json"
        self.lock = threading.RLock()
        self.local_entries = self._load_local_catalog()
        self.cache = self._load_cache()
        self.kit_cache: dict[str, dict | None] = {}
        self.search_cache: dict[str, list[str]] = {}
        self.bandai_kit_cache: dict[str, dict | None] = {}
        self.image_paths: dict[str, str] = {}
        self._host_safety_cache: dict[str, bool] = {}
        self._name_suggestion_cache: dict[str, list[str]] = {}

    # ---------- local catalog ----------
    def _load_local_catalog(self) -> list[dict]:
        path = self.root / "catalog.json"
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
        entries = []
        for item in data if isinstance(data, list) else []:
            if not isinstance(item, dict):
                continue
            groups = item.get("match_all") or []
            compiled = []
            try:
                compiled = [re.compile("|".join(group), re.IGNORECASE) for group in groups if isinstance(group, list)]
            except re.error:
                continue
            entry = dict(item)
            entry["_matchers"] = compiled
            entries.append(entry)
        return entries

    def _local_match(self, name: str, grade: str, scale: str) -> dict | None:
        compact_name = re.sub(r"\s+", "", name)
        for entry in self.local_entries:
            if not entry["_matchers"] or not all(matcher.search(compact_name) for matcher in entry["_matchers"]):
                continue
            entry_grade = _normalize_grade(entry.get("grade"))
            entry_scale = str(entry.get("scale") or "")
            if grade and entry_grade and grade != entry_grade:
                continue
            if scale and entry_scale and scale != entry_scale:
                continue
            return {
                "status": "matched",
                "local": True,
                "name": entry.get("name", ""),
                "englishName": entry.get("english", ""),
                "grade": entry_grade,
                "scale": entry_scale,
                "series": entry.get("series", ""),
                "image": entry.get("image", ""),
                "source": entry.get("source") or "内置资料库",
                "sourceUrl": entry.get("sourceUrl", ""),
            }
        return None

    # ---------- disk cache ----------
    def _load_cache(self) -> dict:
        try:
            data = json.loads(self.cache_path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except (OSError, ValueError):
            return {}

    def _save_cache(self) -> None:
        with self.lock:
            try:
                self.data_dir.mkdir(parents=True, exist_ok=True)
                temp = self.cache_path.with_suffix(".tmp")
                temp.write_text(json.dumps(self.cache, ensure_ascii=False, indent=2), encoding="utf-8")
                temp.replace(self.cache_path)
            except OSError:
                pass

    # ---------- public lookup ----------
    def lookup(self, item: dict) -> dict:
        name = str(item.get("name") or "").strip()[:120]
        grade = _normalize_grade(item.get("grade"))
        scale = str(item.get("scale") or "").strip()
        if not name:
            return {"status": "error", "message": "缺少机体名称。"}

        local = self._local_match(name, grade, scale)
        if local:
            if local.get("image") and not (self.root / local["image"].lstrip("/")).exists():
                local["image"] = ""
            return local

        key = f"{CATALOG_CACHE_VERSION}|{name.lower()}|{grade}|{scale}"
        cached = self.cache.get(key)
        if cached and time.time() - float(cached.get("cachedAt", 0)) < CACHE_TTL_SECONDS:
            result = dict(cached.get("result") or {})
            image = str(result.get("image") or "")
            if not image or (self.root / image.lstrip("/")).exists():
                result["cached"] = True
                return result
        try:
            result = self._online_lookup(name, grade, scale)
        except Exception as error:  # network failures should not break a batch
            return {"status": "error", "message": f"联网查询失败：{error}"}

        if result and result.get("status") == "matched":
            result["cachedAt"] = int(time.time())
            with self.lock:
                self.cache[key] = {"cachedAt": time.time(), "result": result}
            self._save_cache()
        return result or {"status": "not_found"}

    def lookup_many(self, items: list[dict]) -> list[dict]:
        if not items:
            return []
        items = items[:MAX_LOOKUP_ITEMS]
        results: list[dict | None] = [None] * len(items)
        with ThreadPoolExecutor(max_workers=min(4, len(items))) as pool:
            futures = {pool.submit(self.lookup, item): index for index, item in enumerate(items)}
            for future in as_completed(futures):
                index = futures[future]
                try:
                    results[index] = future.result()
                except Exception as error:
                    results[index] = {"status": "error", "message": str(error)}
        return [result or {"status": "error", "message": "查询失败。"} for result in results]

    # ---------- online lookup ----------
    def web_name_suggestions(self, name: str) -> list[str]:
        """百度搜索联想词，作为 OCR 名称的联网候选写法。"""
        query = str(name or "").strip()[:80]
        if not query:
            return []
        with self.lock:
            cached = self._name_suggestion_cache.get(query)
        if cached is not None:
            return list(cached)
        try:
            raw = self._fetch_text(
                BAIDU_SUGGEST + "?" + urllib.parse.urlencode({"prod": "pc", "wd": query}),
                timeout=6,
            )
            payload = json.loads(raw)
        except Exception:
            payload = {}
        suggestions: list[str] = []
        for entry in payload.get("g") or []:
            if not isinstance(entry, dict):
                continue
            value = str(entry.get("q") or "").strip()
            if not value or value == query or value in suggestions or len(value) > 80:
                continue
            suggestions.append(value)
        suggestions = suggestions[:4]
        with self.lock:
            self._name_suggestion_cache[query] = suggestions
        return suggestions

    def _online_lookup(self, name: str, grade: str, scale: str) -> dict | None:
        official = self._lookup_bandai_hobby(name, grade, scale)
        if official:
            return official

        queries = self._build_queries(name, grade)
        best_meta = None
        best_score = 0
        best_query = ""
        for query in queries:
            slugs = self._search_gunpla_hangar(query)[:8]
            compatible = [slug for slug in slugs if self._slug_grade_compatible(slug, grade)]
            compatible.sort(key=lambda slug: self._slug_relevance(slug, query), reverse=True)
            fetched = 0
            for slug in compatible[:3]:
                meta = self._fetch_gunpla_kit(slug)
                if not meta:
                    continue
                fetched += 1
                score = self._score_candidate(meta, query, grade, scale)
                if score is not None and score > best_score:
                    best_score = score
                    best_meta = meta
                    best_query = query
                if fetched >= 2 and best_score >= 7:
                    break
            if best_score >= 7:
                break

        if best_meta and best_score >= 5:
            image = ""
            if best_meta.get("image"):
                image = self._download_cover(best_meta["image"], best_meta.get("slug", "kit"))
            series = _translate_series(best_meta.get("series"))
            if not series:
                series = self._infer_series(best_meta.get("name", ""))
            result = {
                "status": "matched",
                "name": best_meta.get("name", ""),
                "englishName": best_meta.get("name", ""),
                "grade": best_meta.get("grade") or grade,
                "scale": best_meta.get("scale") or scale,
                "series": series,
                "image": image,
                "source": "Gunpla Hangar",
                "sourceUrl": best_meta.get("sourceUrl", ""),
                "query": best_query,
            }
            if not image:
                fallback = self._fallback_78dm(name, grade, scale)
                if fallback and fallback.get("image"):
                    result["image"] = fallback["image"]
                    result["source"] = f"{result['source']} / 78dm"
                    if not result["series"]:
                        result["series"] = fallback.get("series", "")
            if not image:
                web = self._fallback_web_cover(name, grade, scale)
                if web:
                    result["image"] = web["image"]
                    result["source"] = f"{result['source']} / {web['source']}"
                    if not result.get("sourceUrl"):
                        result["sourceUrl"] = web.get("sourceUrl", "")
            return result

        fallback = self._fallback_78dm(name, grade, scale)
        if fallback and fallback.get("image"):
            return fallback
        web = self._fallback_web_cover(name, grade, scale)
        if web:
            return {
                "status": "matched",
                "name": name,
                "englishName": name,
                "grade": grade or "OTHER",
                "scale": scale or "无比例",
                "series": self._infer_series(name),
                "image": web["image"],
                "source": web["source"],
                "sourceUrl": web.get("sourceUrl", ""),
            }
        return None

    def _build_queries(self, name: str, grade: str) -> list[str]:
        work = name
        english_parts: list[str] = []
        for chinese, english in ALIASES:
            if chinese and chinese in work:
                if english not in english_parts:
                    english_parts.append(english)
                work = work.replace(chinese, " ")
        for chinese, english in VARIANTS:
            if chinese and chinese in work:
                if english not in english_parts:
                    english_parts.append(english)
                work = work.replace(chinese, " ")
        latin_tokens = re.findall(r"[A-Za-z][A-Za-z0-9.\-]{1,}", work)
        for token in latin_tokens:
            normalized = token.strip(".-")
            if len(normalized) < 2:
                continue
            upper = normalized.upper()
            if upper in {
                "BANDAI", "HGUC", "HGCE", "HGBF", "HGTWFM", "HGIBO", "MEGA",
                "RG", "MG", "PG", "EG", "SD", "FM", "VER.KA",
            }:
                continue
            if normalized.lower() in {"gundam", "gunpla"}:
                continue
            if not re.search(r"\d|-", normalized):
                continue
            english_parts.append(normalized)
        if "高达" in name and not any("gundam" in part.lower() for part in english_parts):
            english_parts.append("Gundam")
        unique_parts = []
        seen = set()
        for part in english_parts:
            key = part.lower()
            if key not in seen:
                seen.add(key)
                unique_parts.append(part)
        core = " ".join(unique_parts).strip()
        queries = []
        if core:
            queries.append(core)
        return queries[:1]

    def _search_gunpla_hangar(self, query: str) -> list[str]:
        cache_key = query.lower()
        with self.lock:
            cached = self.search_cache.get(cache_key)
        if cached is not None:
            return cached
        url = f"{GUNPLA_HANGAR}/kits?" + urllib.parse.urlencode({"q": query})
        raw = self._fetch_text(url)
        slugs = []
        if raw:
            for match in re.finditer(r'href="(/kits/[^"#?]+)"', raw):
                slug = html.unescape(match.group(1)).strip("/").split("/")[-1]
                if slug and slug not in slugs:
                    slugs.append(slug)
        slugs = slugs[:8]
        with self.lock:
            self.search_cache[cache_key] = slugs
        return slugs

    def _slug_grade_compatible(self, slug: str, grade: str) -> bool:
        if not grade or grade == "OTHER":
            return True
        prefix = slug.split("-", 1)[0].upper()
        return _normalize_grade(prefix) == grade

    def _slug_relevance(self, slug: str, query: str) -> int:
        slug_text = slug.lower()
        tokens = [
            token for token in re.findall(r"[a-z0-9][a-z0-9.\-]{1,}", query.lower())
            if token not in {"gundam", "hg", "hguc", "rg", "mg", "pg", "eg", "sd", "mega", "fm"}
        ]
        score = sum(2 for token in tokens if token in slug_text)
        for word in EXTRA_VARIANT_WORDS:
            if word in slug_text and word not in query.lower():
                score -= 1
        return score

    def _fetch_gunpla_kit(self, slug: str) -> dict | None:
        with self.lock:
            if slug in self.kit_cache:
                return self.kit_cache[slug]
        url = f"{GUNPLA_HANGAR}/kits/{slug}"
        page = self._fetch_text(url)
        if not page:
            with self.lock:
                self.kit_cache[slug] = None
            return None
        meta = self._parse_gunpla_page(slug, page)
        with self.lock:
            self.kit_cache[slug] = meta
        return meta

    def _parse_gunpla_page(self, slug: str, page: str) -> dict | None:
        product = None
        for match in re.finditer(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', page, re.S | re.I):
            try:
                data = json.loads(match.group(1))
            except ValueError:
                continue
            if isinstance(data, dict) and data.get("@type") == "Product":
                product = data
                break
        if product:
            properties = {
                item.get("name"): item.get("value")
                for item in product.get("additionalProperty", [])
                if isinstance(item, dict)
            }
            image = product.get("image")
            if isinstance(image, dict):
                image = image.get("url")
            name = str(product.get("name") or "")
            return {
                "slug": slug,
                "name": name,
                "grade": _normalize_grade(properties.get("Grade") or self._grade_from_name(name)),
                "scale": str(properties.get("Scale") or self._scale_from_name(name) or ""),
                "series": str(properties.get("Series") or ""),
                "image": str(image or ""),
                "sourceUrl": f"{GUNPLA_HANGAR}/kits/{slug}",
            }

        title_match = re.search(r"<title>(.*?)</title>", page, re.S | re.I)
        title = html.unescape(title_match.group(1)) if title_match else slug
        title = re.sub(r"\s*\|\s*Gunpla Hangar\s*$", "", title, flags=re.I)
        name = re.split(r"\s+-\s+20\d{2}", title, maxsplit=1)[0].strip()
        series = ""
        series_match = re.search(r'href="/series/[^"]+"[^>]*>(.*?)</a>', page, re.S | re.I)
        if series_match:
            series = html.unescape(re.sub(r"<[^>]+>", "", series_match.group(1))).strip()
        image = ""
        image_match = re.search(
            rf'https://gunplahangar\.com/img/kits/{re.escape(slug)}/box-art-1024\.jpg',
            page,
            re.I,
        )
        if image_match:
            image = html.unescape(image_match.group(0))
        return {
            "slug": slug,
            "name": name,
            "grade": _normalize_grade(self._grade_from_name(name)),
            "scale": self._scale_from_name(name),
            "series": series,
            "image": image or f"{GUNPLA_HANGAR}/img/kits/{slug}/box-art-1024.jpg",
            "sourceUrl": f"{GUNPLA_HANGAR}/kits/{slug}",
        }

    def _grade_from_name(self, name: str) -> str:
        match = re.match(r"\s*([A-Za-z]+)", name or "")
        return match.group(1) if match else ""

    def _scale_from_name(self, name: str) -> str:
        match = re.search(r"1\s*/\s*(144|100|60|48|35)", name or "")
        return f"1/{match.group(1)}" if match else ""

    def _score_candidate(self, meta: dict, query: str, grade: str, scale: str) -> int | None:
        name = str(meta.get("name") or "").lower()
        query_lower = query.lower()
        tokens = [
            token for token in re.findall(r"[a-z0-9][a-z0-9.\-]{1,}", query_lower)
            if token not in {"gundam", "hg", "hguc", "hgce", "hgtwfm", "hgibo", "rg", "mg", "pg", "eg", "sd", "mega", "fm"}
        ]
        if not tokens:
            return None
        for term in VARIANT_QUERY_TERMS:
            if term in query_lower and term not in name:
                return None
        covered = sum(1 for token in tokens if token in name)
        if covered == 0:
            return None
        candidate_grade = _normalize_grade(meta.get("grade"))
        if grade and grade != "OTHER" and candidate_grade != grade:
            return None
        candidate_scale = str(meta.get("scale") or "")
        if scale and candidate_scale and candidate_scale != scale:
            return None
        score = covered * 3
        if grade and candidate_grade == grade:
            score += 3
        if scale and candidate_scale == scale:
            score += 2
        for word in EXTRA_VARIANT_WORDS:
            if word in name and word not in query_lower:
                score -= 1
        if "rebuild" in name and "rebuild" not in query_lower:
            score -= 2
        return score

    def _infer_series(self, name: str) -> str:
        for pattern, series in SERIES_BY_MS:
            if re.search(pattern, name or "", re.IGNORECASE):
                return series
        return ""

    # ---------- Bandai Hobby China lookup ----------
    def _lookup_bandai_hobby(self, name: str, grade: str, scale: str) -> dict | None:
        """Look up the official Bandai Hobby China catalog and box art.

        The Chinese official site exposes a keyword search at /item_all and
        product details at /index/index/detail/id/<id>. Product galleries put
        the packaging/box-art illustration last, so the last gallery image is
        used as the cover when available.
        """
        queries = self._build_bandai_queries(name)
        best = None
        best_score = 0
        for query in queries:
            try:
                raw = self._fetch_text(
                    BANDAI_HOBBY + "/item_all?" + urllib.parse.urlencode({"keyword": query}),
                    timeout=10,
                )
            except Exception:
                continue
            if not raw:
                continue
            for product_id, title, image_url in self._parse_bandai_cards(raw)[:12]:
                if ACCESSORY_WORDS.search(title):
                    continue
                if self._bandai_variant_rejected(name, title):
                    continue
                card_grade = _normalize_grade(self._grade_from_name(title))
                card_scale = self._scale_from_name(title) or _infer_scale(card_grade)
                if grade and grade != "OTHER" and card_grade and card_grade != grade:
                    continue
                if scale and card_scale and card_scale != scale:
                    continue
                score = self._bandai_match_score(name, title, card_grade, card_scale, grade, scale)
                if score > best_score:
                    best_score = score
                    best = {
                        "id": product_id,
                        "title": title,
                        "imageUrl": image_url,
                        "grade": card_grade,
                        "scale": card_scale,
                    }
            if best_score >= 7:
                break
        if not best or best_score < 4:
            return None

        detail = self._fetch_bandai_detail(best["id"])
        if not detail:
            detail = {
                "title": best["title"],
                "series": "",
                "imageUrl": best["imageUrl"],
            }
        title = detail.get("title") or best["title"]
        product_id = best["id"]
        image = self._download_cover(
            detail.get("imageUrl") or best["imageUrl"],
            f"bandai-{product_id}",
        )
        if not image:
            return None
        series = self._translate_bandai_series(detail.get("series", ""), title)
        return {
            "status": "matched",
            "name": title,
            "englishName": "",
            "grade": _normalize_grade(self._grade_from_name(title)) or best["grade"] or grade,
            "scale": self._scale_from_name(title) or best["scale"] or scale,
            "series": series,
            "image": image,
            "source": "Bandai Hobby China",
            "sourceUrl": f"{BANDAI_HOBBY}/index/index/detail/id/{product_id}",
        }

    def _build_bandai_queries(self, name: str) -> list[str]:
        cleaned = NOISE_CN.sub(" ", name)
        cleaned = re.sub(r"[【】\[\]（）()<>《》/|]+", " ", cleaned)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        candidates = []
        # The official Chinese catalog sometimes spells character names with a
        # middle dot (基拉·多加), while marketplace titles usually omit it.
        for chinese, official in (
            ("基拉多加", "基拉·多加"),
            ("基拉德卡", "基拉·多加"),
            ("扎古ii", "扎古II"),
            ("扎古", "扎古II"),
            ("蝶影卡碧尼", "蝶影卡碧尼"),
            ("卡碧尼巴比隆", "蝶影卡碧尼"),
        ):
            if chinese in name.casefold() and official not in candidates:
                candidates.append(official)
        if cleaned and cleaned not in candidates:
            candidates.append(cleaned)
        # A shorter query before the first parenthesis often matches better.
        short = re.split(r"[（(【\[]", cleaned, maxsplit=1)[0].strip()
        if short and short not in candidates:
            candidates.append(short)
        return candidates[:3]

    def _parse_bandai_cards(self, raw: str) -> list[tuple[str, str, str]]:
        pattern = re.compile(
            r'<a href="(/index/index/detail/id/(\d+))" class="c-card p-card[^"]*"[^>]*>(.*?)</a>',
            re.S | re.I,
        )
        cards = []
        seen = set()
        for match in pattern.finditer(raw):
            product_id = match.group(2)
            if product_id in seen:
                continue
            block = match.group(3)
            title_match = re.search(r'<div class="p-card__tit">(.*?)</div>', block, re.S)
            image_match = re.search(r'<img[^>]+(?:data-src|src)="([^"]+)"', block, re.S)
            if not title_match:
                continue
            title = html.unescape(re.sub(r"<[^>]+>", "", title_match.group(1))).strip()
            image_url = html.unescape(image_match.group(1)).strip() if image_match else ""
            if not title:
                continue
            seen.add(product_id)
            cards.append((product_id, title, image_url))
        return cards

    def _fetch_bandai_detail(self, product_id: str) -> dict | None:
        with self.lock:
            cached = self.bandai_kit_cache.get(product_id)
        if cached is not None:
            return cached
        try:
            page = self._fetch_text(f"{BANDAI_HOBBY}/index/index/detail/id/{product_id}", timeout=12)
        except Exception:
            page = ""
        detail = self._parse_bandai_detail(page) if page else None
        with self.lock:
            self.bandai_kit_cache[product_id] = detail
        return detail

    def _parse_bandai_detail(self, page: str) -> dict | None:
        title_match = re.search(r'<h1[^>]+class="p-heading__h1-product"[^>]*>(.*?)</h1>', page, re.S | re.I)
        if not title_match:
            return None
        title = html.unescape(re.sub(r"<[^>]+>", "", title_match.group(1))).strip()
        series = ""
        for match in re.finditer(
            r'<a class="p-breadcrumb__txt"[^>]+href="/index/index/series/cate/[^"]+"[^>]*>(.*?)</a>',
            page,
            re.S | re.I,
        ):
            text = html.unescape(re.sub(r"<[^>]+>", "", match.group(1))).strip()
            if text and text not in {"TOP", "高达模型", "商品一览"} and text != title:
                series = text
                break
        if not series:
            plain = re.sub(r"<[^>]+>", " ", page)
            plain = html.unescape(re.sub(r"\s+", " ", plain))
            for match in re.finditer(r"《([^》]{2,80})》", plain):
                candidate = match.group(1).strip()
                if "高达" in candidate or "GUNDAM" in candidate.upper():
                    series = candidate
                    break
        gallery = []
        for tag in re.finditer(r"<a\b[^>]*>", page, re.S | re.I):
            value = tag.group(0)
            if "data-fancybox=\"gallery\"" not in value:
                continue
            href_match = re.search(r'href="([^"]+)"', value, re.I)
            if href_match:
                href = html.unescape(href_match.group(1)).strip()
                if href and href not in gallery:
                    gallery.append(href)
        image_url = gallery[-1] if gallery else ""
        return {"title": title, "series": series, "imageUrl": image_url}

    def _bandai_variant_rejected(self, desired: str, title: str) -> bool:
        """Reject qualifier variants the user did not ask for.

        Official search is a substring search, so a query for 自由高达 also
        returns 强袭自由高达 / 飞升自由高达. Those are different mobile suits.
        """
        for qualifier in (
            "强袭自由", "非凡强袭", "飞升", "模型君", "彩透", "透明",
            "电镀", "金属", "基地", "限定", "特殊", "水贴",
        ):
            if qualifier not in desired and qualifier in title:
                return True
        return False

    def _bandai_match_score(self, desired: str, title: str, card_grade: str, card_scale: str, grade: str, scale: str) -> int:
        desired_clean = re.sub(r"\s+", "", NOISE_CN.sub("", desired))
        title_clean = re.sub(r"\s+", "", NOISE_CN.sub("", title))
        score = self._chinese_match_score(desired, title)
        if desired_clean and desired_clean in title_clean:
            # Prefer the shortest title containing the desired name. This
            # avoids picking 强袭自由高达 when the user asked for 自由高达.
            prefix = title_clean.index(desired_clean)
            score += 5 - min(4, prefix // 2)
        else:
            score -= 2
        if grade and grade != "OTHER" and card_grade == grade:
            score += 3
        if scale and card_scale == scale:
            score += 2
        if "限定" in title and "限定" not in desired:
            score -= 2
        for qualifier in ("强袭自由", "非凡强袭", "模型君", "飞升", "彩透", "透明", "电镀", "金属", "基地", "Ver.", "特殊"):
            if qualifier not in desired and qualifier in title:
                score -= 3
        return score

    def _translate_bandai_series(self, series: str, title: str) -> str:
        translated = _translate_series(series)
        if translated:
            return translated
        inferred = self._infer_series(title)
        return inferred or (series or "")

    # ---------- 78dm cover fallback ----------
    def _fallback_78dm(self, name: str, grade: str, scale: str) -> dict | None:
        queries = self._build_78dm_queries(name)
        best = None
        best_score = 0
        for query in queries:
            try:
                raw = self._fetch_text(
                    SEARCH_78DM + "?" + urllib.parse.urlencode({"keyword": query}),
                    timeout=10,
                )
            except Exception:
                continue
            if not raw:
                continue
            cards = self._parse_78dm_cards(raw)
            for title, image_url, product_id in cards[:10]:
                if ACCESSORY_WORDS.search(title):
                    continue
                card_grade = _normalize_grade(self._grade_from_name(title))
                card_scale = self._scale_from_name(title) or _infer_scale(card_grade)
                if grade and grade != "OTHER" and card_grade != grade:
                    continue
                if scale and card_scale != scale:
                    continue
                score = self._chinese_match_score(name, title) + (3 if card_grade == grade else 0) + (2 if card_scale == scale else 0)
                if score > best_score:
                    best_score = score
                    best = {
                        "status": "matched",
                        "name": "",
                        "englishName": "",
                        "grade": card_grade or grade,
                        "scale": card_scale or scale,
                        "series": self._infer_series(title),
                        "image": "",
                        "imageUrl": image_url,
                        "productId": product_id,
                        "source": "78dm",
                        "sourceUrl": f"https://www.78dm.net/ct/{product_id}.html",
                    }
        if best and best_score >= 3:
            image = self._download_cover(best["imageUrl"], f"78dm-{best['productId']}")
            if image:
                best["image"] = image
                best.pop("imageUrl", None)
                best.pop("productId", None)
                return best
        return None

    # ---------- whole-web cover fallback ----------
    def _host_is_public(self, host: str) -> bool:
        host = str(host or "").strip().lower()
        if not host:
            return False
        if host in self._host_safety_cache:
            return self._host_safety_cache[host]
        try:
            infos = socket.getaddrinfo(host, None)
        except OSError:
            self._host_safety_cache[host] = False
            return False
        if not infos:
            self._host_safety_cache[host] = False
            return False
        safe = True
        for info in infos:
            try:
                address = str(info[4][0]).split("%", 1)[0]
                ip = ipaddress.ip_address(address)
            except (IndexError, ValueError):
                safe = False
                break
            if not ip.is_global:
                safe = False
                break
        self._host_safety_cache[host] = safe
        return safe

    def _safe_image_url(self, url: str) -> bool:
        try:
            parsed = urllib.parse.urlsplit(str(url or "").strip())
        except ValueError:
            return False
        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
            return False
        if parsed.username or parsed.password:
            return False
        try:
            port = parsed.port
        except ValueError:
            return False
        if port not in {None, 80, 443}:
            return False
        return self._host_is_public(parsed.hostname)

    @staticmethod
    def _decode_image_url(value: str) -> str:
        text = html.unescape(str(value or "")).replace("\\/", "/").strip()
        if text.startswith("//"):
            text = "https:" + text
        return text

    @staticmethod
    def _parse_bing_images(raw: str) -> list[dict]:
        images: list[dict] = []
        titles = [
            html.unescape(item)
            for item in re.findall(r't(?:itle)?&quot;:&quot;(.*?)&quot;', raw)
        ]
        seen = set()
        patterns = (
            r'murl&quot;:&quot;(.*?)&quot;',
            r'"murl":"(.*?)"',
            r'murl%22%3A%22(.*?)%22',
        )
        thumbs = [
            CatalogService._decode_image_url(item)
            for item in re.findall(r'turl&quot;:&quot;(.*?)&quot;', raw)
        ]
        for pattern in patterns:
            for index, value in enumerate(re.findall(pattern, raw)):
                url = CatalogService._decode_image_url(value)
                if not url or url in seen:
                    continue
                seen.add(url)
                images.append({
                    "url": url,
                    "thumb": thumbs[index] if index < len(thumbs) else "",
                    "title": titles[index] if index < len(titles) else "",
                    "page": "",
                })
        return images

    @staticmethod
    def _parse_baidu_images(raw: str) -> list[dict]:
        try:
            payload = json.loads(raw)
        except (TypeError, ValueError):
            return []
        images = []
        for item in payload.get("data") or []:
            if not isinstance(item, dict):
                continue
            title = str(item.get("fromPageTitleEnc") or item.get("fromPageTitle") or "").strip()
            title = re.sub(r"<[^>]+>", "", html.unescape(title))
            page = str(item.get("fromURL") or item.get("fromURLHost") or "").strip()
            for key in ("middleURL", "thumbURL", "hoverURL"):
                url = CatalogService._decode_image_url(item.get(key) or "")
                if url:
                    images.append({
                        "url": url,
                        "thumb": CatalogService._decode_image_url(item.get("thumbURL") or ""),
                        "title": title,
                        "page": page,
                    })
        return images

    def _web_image_candidates(self, query: str, engine: str) -> list[dict]:
        if engine == "baidu":
            params = {
                "tn": "resultjson_com",
                "logid": "gunpla-archive",
                "ipn": "rj",
                "ct": "201326592",
                "is": "",
                "fp": "result",
                "fr": "",
                "word": query,
                "queryWord": query,
                "cl": "2",
                "lm": "-1",
                "ie": "utf-8",
                "oe": "utf-8",
                "st": "-1",
                "z": "",
                "ic": "",
                "hd": "",
                "latest": "",
                "copyright": "",
                "s": "",
                "se": "",
                "tab": "",
                "width": "",
                "height": "",
                "face": "0",
                "istype": "2",
                "qc": "",
                "nc": "1",
                "expermode": "",
                "nojc": "",
                "isAsync": "",
                "pn": "0",
                "rn": "30",
            }
            raw = self._fetch_text(BAIDU_IMAGES + "?" + urllib.parse.urlencode(params), timeout=10)
            return self._parse_baidu_images(raw)
        raw = self._fetch_text(
            BING_IMAGES + "?" + urllib.parse.urlencode({"q": query, "form": "HDRSC2", "first": "1"}),
            timeout=10,
        )
        return self._parse_bing_images(raw)

    def _fallback_web_cover(self, name: str, grade: str, scale: str) -> dict | None:
        """全网图片搜索兜底，优先官网图片，其次百度/必应图片。"""
        queries = [
            f"{name} {grade or ''} {scale or ''} 万代 高达 模型 盒绘",
            f"{name} 高达 模型 封面",
            f"{name} gundam box art",
            f"site:bandai-hobby.net {name} ガンプラ",
        ]
        seen_urls: set[str] = set()
        downloads = 0
        search_calls = 0
        for query in queries:
            query = " ".join(query.split())
            for engine in ("baidu", "bing"):
                if search_calls >= 4:
                    return None
                search_calls += 1
                try:
                    candidates = self._web_image_candidates(query, engine)
                except Exception:
                    continue
                scored = []
                for candidate in candidates:
                    url = candidate.get("url") or ""
                    title = str(candidate.get("title") or "").strip()
                    if not url or not title or url in seen_urls:
                        continue
                    score = self._chinese_match_score(name, title)
                    title_lower = title.lower()
                    if grade and grade.lower() in title_lower:
                        score += 3
                    if scale and scale.lower().replace("1/", "") in title_lower:
                        score += 1
                    if len(name) >= 2 and name in title:
                        score += 4
                    if score > 0:
                        scored.append((score, candidate))
                scored.sort(key=lambda pair: pair[0], reverse=True)
                for score, candidate in scored[:4]:
                    if score < 2:
                        continue
                    for key in ("url", "thumb"):
                        url = candidate.get(key) or ""
                        if not url or url in seen_urls or downloads >= 5:
                            continue
                        seen_urls.add(url)
                        if not self._safe_image_url(url):
                            continue
                        downloads += 1
                        derived = hashlib.sha1(url.encode("utf-8")).hexdigest()[:16]
                        image = self._download_cover(url, f"web-{derived}")
                        if not image:
                            continue
                        host = (urllib.parse.urlsplit(url).hostname or "").lower()
                        is_official = any(host == domain or host.endswith("." + domain) for domain in OFFICIAL_IMAGE_DOMAINS)
                        label = "官网图片" if is_official else ("百度图片" if engine == "baidu" else "必应图片")
                        return {
                            "image": image,
                            "source": label,
                            "sourceUrl": candidate.get("page") or "",
                        }
        return None

    def _build_78dm_queries(self, name: str) -> list[str]:
        cleaned = NOISE_CN.sub("", name)
        cleaned = re.sub(r"[^\u4e00-\u9fffA-Za-z0-9 \-]", " ", cleaned)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        queries = []
        alias_terms = [chinese for chinese, english in ALIASES if chinese in name]
        for term in alias_terms:
            if term and term not in queries:
                queries.append(term)
        if cleaned:
            cutoff = cleaned[:30].strip()
            if cutoff and cutoff not in queries:
                queries.append(cutoff)
        return queries[:2]

    def _parse_78dm_cards(self, raw: str) -> list[tuple[str, str, str]]:
        pattern = re.compile(
            r'<a href="//acg\.78dm\.net/ct/(\d+)\.html"[^>]*data-pjax="0">\s*'
            r'<div class="image is-4by5">\s*'
            r'<img[^>]*data-src="([^"]+)"[^>]*>.*?'
            r'<div class="inner-title">\s*<p>(.*?)</p>',
            re.S | re.I,
        )
        cards = []
        for match in pattern.finditer(raw):
            product_id = match.group(1)
            image_url = html.unescape(match.group(2))
            title = html.unescape(re.sub(r"<[^>]+>", "", match.group(3))).strip()
            if title:
                cards.append((title, image_url, product_id))
        return cards

    def _chinese_match_score(self, desired: str, title: str) -> int:
        desired_clean = NOISE_CN.sub("", desired)
        title_clean = NOISE_CN.sub("", title)
        score = 0
        for chinese, english in ALIASES:
            if chinese in desired_clean and chinese in title_clean:
                score += 2
        desired_grams = {desired_clean[index:index + 2] for index in range(max(0, len(desired_clean) - 1)) if re.match(r"[\u4e00-\u9fff]{2}", desired_clean[index:index + 2])}
        title_grams = {title_clean[index:index + 2] for index in range(max(0, len(title_clean) - 1))}
        score += len(desired_grams & title_grams)
        return score

    # ---------- files / network ----------
    def _download_cover(self, url: str, key: str) -> str:
        url = str(url or "").strip()
        if not url:
            return ""
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme not in {"http", "https"} or not self._safe_image_url(url):
            return ""
        safe_key = re.sub(r"[^a-zA-Z0-9_-]+", "-", key).strip("-")[:60] or "cover"
        for existing in self.cover_dir.glob(f"lib-{safe_key}.*"):
            relative = "/" + existing.relative_to(self.root).as_posix()
            self.image_paths[url] = relative
            return relative
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=FETCH_TIMEOUT) as response:
                if not self._safe_image_url(response.geturl()):
                    return ""
                content_type = (response.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                data = response.read(MAX_REMOTE_IMAGE_BYTES + 1)
        except Exception:
            return ""
        if not data or len(data) > MAX_REMOTE_IMAGE_BYTES:
            return ""
        extension = _image_extension(data, content_type)
        if not extension:
            return ""
        filename = f"lib-{safe_key}{extension}"
        target = self.cover_dir / filename
        try:
            temp = target.with_suffix(target.suffix + ".tmp")
            temp.write_bytes(data)
            temp.replace(target)
        except OSError:
            return ""
        relative = "/" + target.relative_to(self.root).as_posix()
        self.image_paths[url] = relative
        return relative

    def _fetch_text(self, url: str, timeout: int = FETCH_TIMEOUT) -> str:
        request = urllib.request.Request(url, headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/json;q=0.8",
        })
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read(5 * 1024 * 1024)
            charset = response.headers.get_content_charset() or "utf-8"
        return raw.decode(charset, errors="replace")
