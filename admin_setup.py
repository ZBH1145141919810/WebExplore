#!/usr/bin/env python3
"""Create or reset the independent administrator account.

Run this only on the server:

    python3 admin_setup.py --data-dir data --username ZBH --password '...'

The password is written only as a salted PBKDF2 hash in data/admin.json.
"""
from __future__ import annotations

import argparse
import json
import os
import secrets
from pathlib import Path

from serve import hash_password, now_iso, write_json_atomic


def main() -> None:
    parser = argparse.ArgumentParser(description="Initialize the Gunpla Archive administrator account.")
    parser.add_argument("--data-dir", type=Path, default=Path(__file__).resolve().parent / "data")
    parser.add_argument("--username", default="admin")
    parser.add_argument("--nickname", default="")
    parser.add_argument("--email", default="")
    parser.add_argument("--password", default="")
    parser.add_argument("--force", action="store_true", help="Replace an existing administrator account.")
    args = parser.parse_args()

    data_dir = args.data_dir.resolve()
    data_dir.mkdir(parents=True, exist_ok=True)
    path = data_dir / "admin.json"
    if path.exists() and not args.force:
        print(f"管理员已存在：{path}")
        print("如需重置，请加 --force。")
        return

    username = str(args.username or "").strip()
    if not username or len(username) > 40:
        raise SystemExit("管理员账号不能为空，且不能超过 40 字。")
    password = str(args.password or "")
    if len(password) < 10:
        password = secrets.token_urlsafe(18)
        generated = True
    else:
        generated = False
    nickname = str(args.nickname or username).strip()[:24] or username
    email = str(args.email or "").strip()[:120]

    record = {
        "version": 1,
        "username": username,
        "nickname": nickname,
        "email": email,
        "passwordHash": hash_password(password),
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    }
    write_json_atomic(path, record)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass

    info_path = data_dir / "admin-account.txt"
    info = (
        "模型档案库管理员账号\n"
        f"后台地址：/admin\n"
        f"管理员账号：{username}\n"
        f"管理员昵称：{nickname}\n"
        f"联系邮箱/手机：{email}\n"
        f"初始化时间：{now_iso()}\n"
        "密码只保存为 PBKDF2 哈希；如果遗失，可在服务器用 --force 重置。\n"
    )
    info_path.write_text(info, encoding="utf-8")
    try:
        os.chmod(info_path, 0o600)
    except OSError:
        pass

    print(f"管理员已初始化：{username}（昵称：{nickname}）")
    print(f"后台地址：/admin")
    if generated:
        print(f"自动生成密码：{password}")
        print("请立即登录后台并在「设置」中修改密码。")
    else:
        print("管理员密码已按参数设置为哈希，未在日志中输出。")
    print(f"账号资料：{info_path}")


if __name__ == "__main__":
    main()
