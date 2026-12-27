"""Friends, friend requests and the private friends' model circle.

The social graph and posts live in one small JSON document under data/. Posts
keep compressed data-URL images so the feature has no extra public file routes;
all reads are authenticated and filtered to friends by the request handler.
"""
from __future__ import annotations

import copy
import json
import os
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

import moderation

MAX_POSTS = 150
MAX_POST_IMAGES = 4
MAX_POST_TEXT = 500
MAX_COMMENT_TEXT = 240
MAX_MESSAGE_TEXT = 500
MAX_MESSAGES = 5000
MAX_STICKERS = 30
MAX_REQUEST_MESSAGE = 120
MAX_REMARK = 24
PRESENCE_TTL = 75
MAX_BLOCKS = 500
MAX_REPORTS = 1000


class SocialError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def write_json_atomic(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    with temporary.open("w", encoding="utf-8") as handle:
        handle.write(text)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, path)


class SocialStore:
    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.lock = threading.RLock()
        self.data = self._load()
        self.presence: dict[str, float] = {}

    def _empty(self) -> dict:
        return {
            "version": 1,
            "friendRequests": [],
            "friendships": [],
            "posts": [],
            "messages": [],
            "stickers": {},
            "blocks": [],
            "reports": [],
        }

    def _load(self) -> dict:
        if not self.path.exists():
            return self._empty()
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                raise ValueError("Invalid social data")
            data.setdefault("version", 1)
            for key in ("friendRequests", "friendships", "posts", "messages"):
                if not isinstance(data.get(key), list):
                    data[key] = []
            for key in ("blocks", "reports"):
                if not isinstance(data.get(key), list):
                    data[key] = []
            for post in data["posts"]:
                if isinstance(post, dict):
                    if not isinstance(post.get("likes"), list):
                        post["likes"] = []
                    if not isinstance(post.get("comments"), list):
                        post["comments"] = []
                    if post.get("reviewStatus") not in {"pending", "approved", "rejected"}:
                        post["reviewStatus"] = "approved"
            if not isinstance(data.get("stickers"), dict):
                data["stickers"] = {}
            return data
        except (OSError, ValueError, json.JSONDecodeError) as error:
            backup = self.path.with_name(f"social.broken-{int(datetime.now().timestamp())}.json")
            try:
                os.replace(self.path, backup)
                print(f"[social] could not read social data ({error}); moved to {backup.name}")
            except OSError:
                print(f"[social] could not read social data ({error}); starting fresh")
            return self._empty()

    def _save(self) -> None:
        try:
            write_json_atomic(self.path, self.data)
        except OSError as error:
            raise SocialError(500, "社交数据写入失败，请检查服务器磁盘空间。") from error

    @staticmethod
    def _pair(a: str, b: str) -> tuple[str, str]:
        return (a, b) if a < b else (b, a)

    def friendship(self, user_id: str, other_id: str) -> dict | None:
        a, b = self._pair(user_id, other_id)
        with self.lock:
            for item in self.data["friendships"]:
                if item.get("a") == a and item.get("b") == b:
                    return copy.deepcopy(item)
        return None

    def friend_ids(self, user_id: str) -> list[str]:
        with self.lock:
            result = []
            for item in self.data["friendships"]:
                if item.get("a") == user_id:
                    result.append(item.get("b"))
                elif item.get("b") == user_id:
                    result.append(item.get("a"))
            return [value for value in result if isinstance(value, str)]

    def friends(self, user_id: str) -> list[dict]:
        with self.lock:
            result = []
            for item in self.data["friendships"]:
                if item.get("a") == user_id:
                    other = item.get("b")
                elif item.get("b") == user_id:
                    other = item.get("a")
                else:
                    continue
                if not isinstance(other, str):
                    continue
                result.append({
                    "friendId": other,
                    "remark": (item.get("remarks") or {}).get(user_id, ""),
                    "since": item.get("createdAt", ""),
                })
            return result

    def blocked_ids(self, user_id: str) -> list[str]:
        with self.lock:
            return [
                str(item.get("blockedId"))
                for item in self.data.get("blocks", [])
                if item.get("userId") == user_id and isinstance(item.get("blockedId"), str)
            ]

    def is_blocked(self, a: str, b: str) -> bool:
        with self.lock:
            return any(
                (item.get("userId") == a and item.get("blockedId") == b)
                or (item.get("userId") == b and item.get("blockedId") == a)
                for item in self.data.get("blocks", [])
            )

    def block_user(self, user_id: str, target_id: str) -> dict:
        if user_id == target_id:
            raise SocialError(400, "不能拉黑自己。")
        with self.lock:
            blocks = self.data.setdefault("blocks", [])
            if not any(item.get("userId") == user_id and item.get("blockedId") == target_id for item in blocks):
                blocks.append({
                    "userId": user_id,
                    "blockedId": target_id,
                    "createdAt": now_iso(),
                })
                if len(blocks) > MAX_BLOCKS:
                    self.data["blocks"] = blocks[-MAX_BLOCKS:]
            pair = self._pair(user_id, target_id)
            self.data["friendships"] = [
                item for item in self.data["friendships"]
                if not (item.get("a") == pair[0] and item.get("b") == pair[1])
            ]
            self.data["friendRequests"] = [
                item for item in self.data["friendRequests"]
                if not (
                    item.get("status") == "pending"
                    and {item.get("from"), item.get("to")} == {user_id, target_id}
                )
            ]
            self._save()
            return {"blockedId": target_id, "blocked": True}

    def unblock_user(self, user_id: str, target_id: str) -> dict:
        with self.lock:
            before = len(self.data.get("blocks", []))
            self.data["blocks"] = [
                item for item in self.data.get("blocks", [])
                if not (item.get("userId") == user_id and item.get("blockedId") == target_id)
            ]
            if len(self.data["blocks"]) == before:
                raise SocialError(404, "没有拉黑这个用户。")
            self._save()
            return {"blockedId": target_id, "blocked": False}

    def report_user(self, user_id: str, target_id: str, reason: object) -> dict:
        if user_id == target_id:
            raise SocialError(400, "不能举报自己。")
        text = str(reason or "").strip()[:500]
        if not text:
            raise SocialError(400, "请填写举报原因。")
        with self.lock:
            report = {
                "id": f"report-{uuid.uuid4().hex}",
                "reporterId": user_id,
                "targetId": target_id,
                "reason": text,
                "status": "open",
                "createdAt": now_iso(),
            }
            self.data.setdefault("reports", []).append(report)
            if len(self.data["reports"]) > MAX_REPORTS:
                self.data["reports"] = self.data["reports"][-MAX_REPORTS:]
            self._save()
            return copy.deepcopy(report)

    def reports(self, limit: int = 200) -> list[dict]:
        with self.lock:
            return [copy.deepcopy(item) for item in self.data.get("reports", [])[-limit:]]

    def pending_requests(self, user_id: str) -> list[dict]:
        with self.lock:
            return [
                copy.deepcopy(item)
                for item in self.data["friendRequests"]
                if item.get("to") == user_id and item.get("status") == "pending"
            ]

    def outgoing_requests(self, user_id: str) -> list[dict]:
        with self.lock:
            return [
                copy.deepcopy(item)
                for item in self.data["friendRequests"]
                if item.get("from") == user_id and item.get("status") == "pending"
            ]

    def send_request(self, from_id: str, to_id: str, message: object = "") -> dict:
        if from_id == to_id:
            raise SocialError(400, "不能添加自己为好友。")
        if self.is_blocked(from_id, to_id):
            raise SocialError(403, "你们之间存在拉黑关系，无法发送好友申请。")
        if self.friendship(from_id, to_id):
            raise SocialError(409, "你们已经是好友了。")
        text = str(message or "").strip()[:MAX_REQUEST_MESSAGE]
        with self.lock:
            for item in self.data["friendRequests"]:
                if item.get("status") != "pending":
                    continue
                if item.get("from") == from_id and item.get("to") == to_id:
                    raise SocialError(409, "你已经发送过好友申请，请等待对方处理。")
                if item.get("from") == to_id and item.get("to") == from_id:
                    raise SocialError(409, "对方已经向你发送了好友申请，请到好友申请中处理。")
            request = {
                "id": f"req-{uuid.uuid4().hex}",
                "from": from_id,
                "to": to_id,
                "message": text,
                "status": "pending",
                "createdAt": now_iso(),
                "respondedAt": "",
            }
            self.data["friendRequests"].append(request)
            self._save()
            return copy.deepcopy(request)

    def respond_request(self, user_id: str, request_id: str, accept: bool) -> dict:
        with self.lock:
            request = None
            for item in self.data["friendRequests"]:
                if item.get("id") == request_id:
                    request = item
                    break
            if not request or request.get("to") != user_id:
                raise SocialError(404, "这条好友申请不存在。")
            if request.get("status") != "pending":
                raise SocialError(409, "这条好友申请已经处理过了。")
            if self.is_blocked(request.get("from"), request.get("to")):
                raise SocialError(403, "你们之间存在拉黑关系，无法处理这条申请。")
            request["status"] = "accepted" if accept else "rejected"
            request["respondedAt"] = now_iso()
            if accept:
                a, b = self._pair(request["from"], request["to"])
                exists = any(item.get("a") == a and item.get("b") == b for item in self.data["friendships"])
                if not exists:
                    self.data["friendships"].append({
                        "a": a,
                        "b": b,
                        "createdAt": now_iso(),
                        "remarks": {},
                    })
            self._save()
            return copy.deepcopy(request)

    def set_remark(self, user_id: str, friend_id: str, remark: object) -> dict:
        a, b = self._pair(user_id, friend_id)
        text = str(remark or "").strip()[:MAX_REMARK]
        with self.lock:
            for item in self.data["friendships"]:
                if item.get("a") == a and item.get("b") == b:
                    remarks = item.get("remarks")
                    if not isinstance(remarks, dict):
                        remarks = {}
                        item["remarks"] = remarks
                    if text:
                        remarks[user_id] = text
                    else:
                        remarks.pop(user_id, None)
                    self._save()
                    return {"friendId": friend_id, "remark": text}
            raise SocialError(404, "你们还不是好友。")

    def create_post(self, user_id: str, text: object, images: object) -> dict:
        text_value = str(text or "").strip()[:MAX_POST_TEXT]
        raw_images = images if isinstance(images, list) else []
        image_values = [str(item).strip() for item in raw_images[:MAX_POST_IMAGES] if str(item).strip()]
        if not text_value and not image_values:
            raise SocialError(400, "请填写文案或添加至少一张图片。")
        if len(image_values) > MAX_POST_IMAGES:
            raise SocialError(400, f"每条动态最多 {MAX_POST_IMAGES} 张图片。")
        with self.lock:
            post = {
                "id": f"post-{uuid.uuid4().hex}",
                "userId": user_id,
                "text": text_value,
                "images": image_values,
                "likes": [],
                "comments": [],
                "createdAt": now_iso(),
            }
            review = moderation.review_post(
                text_value,
                image_values,
                self.path.parent / "moderation-cache",
            )
            post["reviewStatus"] = review["status"]
            post["reviewSource"] = "auto"
            post["reviewReason"] = review["reason"]
            post["submittedAt"] = now_iso()
            post["reviewedAt"] = now_iso()
            self.data["posts"] = [post, *self.data["posts"]][:MAX_POSTS]
            self._save()
            return copy.deepcopy(post)

    def _find_post(self, post_id: str) -> dict | None:
        for item in self.data["posts"]:
            if item.get("id") == post_id:
                return item
        return None

    def get_post(self, post_id: str) -> dict | None:
        with self.lock:
            post = self._find_post(post_id)
            return copy.deepcopy(post) if post else None

    def toggle_like(self, user_id: str, post_id: str) -> dict:
        with self.lock:
            post = self._find_post(post_id)
            if not post:
                raise SocialError(404, "这条动态不存在。")
            likes = post.get("likes")
            if not isinstance(likes, list):
                likes = []
                post["likes"] = likes
            if user_id in likes:
                likes.remove(user_id)
                liked = False
            else:
                likes.append(user_id)
                liked = True
            self._save()
            return {
                "postId": post_id,
                "liked": liked,
                "likesCount": len(likes),
                "likes": list(likes),
            }

    def add_comment(self, user_id: str, post_id: str, text: object) -> dict:
        body = str(text or "").strip()[:MAX_COMMENT_TEXT]
        if not body:
            raise SocialError(400, "评论内容不能为空。")
        review = moderation.review_comment(body)
        if review["status"] == "rejected":
            raise SocialError(400, f"评论未通过自动审核：{review['reason']}")
        with self.lock:
            post = self._find_post(post_id)
            if not post:
                raise SocialError(404, "这条动态不存在。")
            comments = post.get("comments")
            if not isinstance(comments, list):
                comments = []
                post["comments"] = comments
            comment = {
                "id": f"comment-{uuid.uuid4().hex}",
                "userId": user_id,
                "text": body,
                "createdAt": now_iso(),
            }
            comments.append(comment)
            self._save()
            return copy.deepcopy(comment)

    def send_message(self, from_id: str, to_id: str, text: object, image: object = None) -> dict:
        if from_id == to_id:
            raise SocialError(400, "不能给自己发消息。")
        if self.is_blocked(from_id, to_id):
            raise SocialError(403, "你们之间存在拉黑关系，无法发送消息。")
        if not self.friendship(from_id, to_id):
            raise SocialError(403, "只有好友之间才能聊天。")
        body = str(text or "").strip()[:MAX_MESSAGE_TEXT]
        image_text = str(image or "").strip()
        if not body and not image_text:
            raise SocialError(400, "消息内容不能为空。")
        with self.lock:
            message = {
                "id": f"msg-{uuid.uuid4().hex}",
                "from": from_id,
                "to": to_id,
                "text": body,
                "image": image_text,
                "kind": "sticker" if image_text else "text",
                "createdAt": now_iso(),
                "readAt": "",
            }
            messages = [*self.data.get("messages", []), message]
            if len(messages) > MAX_MESSAGES:
                messages = messages[-MAX_MESSAGES:]
            self.data["messages"] = messages
            self._save()
            return copy.deepcopy(message)

    def stickers(self, user_id: str) -> list[dict]:
        with self.lock:
            items = self.data.get("stickers", {}).get(user_id, [])
            return copy.deepcopy(items) if isinstance(items, list) else []

    def add_sticker(self, user_id: str, image: object) -> dict:
        image_text = str(image or "").strip()
        if not image_text:
            raise SocialError(400, "表情图片不能为空。")
        with self.lock:
            all_stickers = self.data.setdefault("stickers", {})
            items = all_stickers.setdefault(user_id, [])
            if not isinstance(items, list):
                items = []
                all_stickers[user_id] = items
            if len(items) >= MAX_STICKERS:
                raise SocialError(400, f"最多保存 {MAX_STICKERS} 个表情包。")
            sticker = {
                "id": f"sticker-{uuid.uuid4().hex}",
                "image": image_text,
                "createdAt": now_iso(),
            }
            items.append(sticker)
            self._save()
            return copy.deepcopy(sticker)

    def delete_sticker(self, user_id: str, sticker_id: str) -> bool:
        with self.lock:
            all_stickers = self.data.get("stickers", {})
            items = all_stickers.get(user_id, [])
            if not isinstance(items, list):
                raise SocialError(404, "表情包不存在。")
            remaining = [item for item in items if item.get("id") != sticker_id]
            if len(remaining) == len(items):
                raise SocialError(404, "表情包不存在。")
            all_stickers[user_id] = remaining
            self._save()
            return True

    def touch_presence(self, user_id: str) -> None:
        with self.lock:
            self.presence[user_id] = time.time()

    def mark_offline(self, user_id: str) -> None:
        with self.lock:
            self.presence.pop(user_id, None)

    def is_online(self, user_id: str) -> bool:
        with self.lock:
            last_seen = self.presence.get(user_id)
            if not isinstance(last_seen, (int, float)):
                return False
            return (time.time() - float(last_seen)) <= PRESENCE_TTL

    def messages_between(self, user_id: str, friend_id: str, mark_read_for: str | None = None) -> list[dict]:
        if self.is_blocked(user_id, friend_id):
            raise SocialError(403, "你们之间存在拉黑关系，无法查看聊天。")
        if not self.friendship(user_id, friend_id):
            raise SocialError(403, "只有好友之间才能聊天。")
        with self.lock:
            messages = [
                copy.deepcopy(item)
                for item in self.data.get("messages", [])
                if (item.get("from") == user_id and item.get("to") == friend_id)
                or (item.get("from") == friend_id and item.get("to") == user_id)
            ]
            if mark_read_for:
                changed = False
                for item in self.data.get("messages", []):
                    if item.get("from") == friend_id and item.get("to") == mark_read_for and not item.get("readAt"):
                        item["readAt"] = now_iso()
                        changed = True
                if changed:
                    self._save()
            return messages[-200:]

    def conversation_summaries(self, user_id: str) -> dict[str, dict]:
        """Unread counts and last message per friend for the friend list."""
        result: dict[str, dict] = {}
        with self.lock:
            for item in self.data.get("messages", []):
                sender = item.get("from")
                recipient = item.get("to")
                if sender != user_id and recipient != user_id:
                    continue
                other = recipient if sender == user_id else sender
                if not isinstance(other, str):
                    continue
                summary = result.setdefault(other, {"unread": 0, "lastMessage": None})
                if recipient == user_id and not item.get("readAt"):
                    summary["unread"] += 1
                summary["lastMessage"] = copy.deepcopy(item)
            return result

    def delete_post(self, user_id: str, post_id: str) -> bool:
        with self.lock:
            remaining = []
            removed = False
            for item in self.data["posts"]:
                if item.get("id") == post_id:
                    if item.get("userId") != user_id:
                        raise SocialError(403, "只能删除自己的动态。")
                    removed = True
                    continue
                remaining.append(item)
            if not removed:
                raise SocialError(404, "这条动态不存在。")
            self.data["posts"] = remaining
            self._save()
            return True

    def list_posts(self, author_ids: set[str], limit: int = 60, viewer_id: str | None = None) -> list[dict]:
        with self.lock:
            result = []
            for item in self.data["posts"]:
                if item.get("userId") not in author_ids:
                    continue
                if item.get("hidden"):
                    continue
                status = item.get("reviewStatus") if item.get("reviewStatus") in {"pending", "approved", "rejected"} else "approved"
                if status != "approved" and item.get("userId") != viewer_id:
                    continue
                result.append(copy.deepcopy(item))
                if len(result) >= limit:
                    break
            return result

    def admin_posts(self, limit: int = 200) -> list[dict]:
        with self.lock:
            result = []
            for item in reversed(self.data["posts"]):
                result.append(copy.deepcopy(item))
                if len(result) >= limit:
                    break
            return result

    def set_post_hidden(self, post_id: str, hidden: bool) -> dict:
        with self.lock:
            post = self._find_post(post_id)
            if not post:
                raise SocialError(404, "这条动态不存在。")
            if hidden:
                post["hidden"] = True
                post["hiddenAt"] = now_iso()
            else:
                post.pop("hidden", None)
                post.pop("hiddenAt", None)
            self._save()
            return copy.deepcopy(post)

    def set_post_review(self, post_id: str, status: str) -> dict:
        if status not in {"approved", "rejected"}:
            raise SocialError(400, "审核结果不正确。")
        with self.lock:
            post = self._find_post(post_id)
            if not post:
                raise SocialError(404, "这条动态不存在。")
            post["reviewStatus"] = status
            post["reviewedAt"] = now_iso()
            post.setdefault("submittedAt", post.get("createdAt") or now_iso())
            self._save()
            return copy.deepcopy(post)

    def stats(self) -> dict:
        with self.lock:
            return {
                "friendships": len(self.data.get("friendships", [])),
                "posts": len(self.data.get("posts", [])),
                "messages": len(self.data.get("messages", [])),
                "hiddenPosts": sum(1 for post in self.data.get("posts", []) if post.get("hidden")),
            }
