#!/usr/bin/env python3
"""Start MODEL ARCHIVE and expose it through a temporary public SSH tunnel.

The website uses local accounts; each visitor's collection is isolated.
The tunnel is provided by localhost.run and uses the built-in Windows OpenSSH
client, so there is no binary download. The public address is random and stays
online only while this script keeps running.
"""
from __future__ import annotations

import argparse
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PUBLIC_URL_RE = re.compile(r"https://[a-z0-9-]+\.lhr\.life")
ANSI_RE = re.compile(r"\x1b\[[0-9;]*m")


def find_free_port(preferred: int) -> int:
    for port in range(preferred, preferred + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            try:
                probe.bind(("127.0.0.1", port))
            except OSError:
                continue
            return port
    raise RuntimeError("没有找到可用的本地端口。")


def local_server_ready(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1.2) as response:
            return response.status == 200
    except (urllib.error.URLError, TimeoutError, OSError):
        return False


def start_local_server(port: int) -> subprocess.Popen[bytes] | None:
    if local_server_ready(port):
        print(f"[server] 复用已在运行的服务：http://127.0.0.1:{port}/")
        return None

    print(f"[server] 正在启动共享服务：http://127.0.0.1:{port}/")
    process = subprocess.Popen(
        [sys.executable, str(ROOT / "serve.py"), "--no-browser", "--port", str(port)],
        cwd=str(ROOT),
    )
    deadline = time.time() + 12
    while time.time() < deadline:
        if process.poll() is not None:
            raise RuntimeError("本地共享服务启动失败，请检查端口占用或 Python 环境。")
        if local_server_ready(port):
            print("[server] 共享服务已就绪。")
            return process
        time.sleep(0.25)
    process.terminate()
    raise RuntimeError("等待本地共享服务超时。")


def copy_to_clipboard(text: str) -> None:
    try:
        if os.name == "nt":
            subprocess.run(["clip"], input=text.encode("ascii", errors="ignore"), check=False)
        elif sys.platform == "darwin":
            subprocess.run(["pbcopy"], input=text.encode(), check=False)
        else:
            subprocess.run(["xclip", "-selection", "clipboard"], input=text.encode(), check=False)
    except Exception:
        pass


def main() -> None:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
    except (AttributeError, OSError):
        pass

    parser = argparse.ArgumentParser(description="通过临时 SSH 隧道公开模型档案库。")
    parser.add_argument("--port", type=int, default=8000, help="本地服务器端口（默认 8000）")
    parser.add_argument("--no-browser", action="store_true", help="不自动打开浏览器")
    args = parser.parse_args()

    ssh = shutil.which("ssh")
    if not ssh:
        print("[错误] 未找到 OpenSSH 客户端。请在 Windows 设置中安装“OpenSSH 客户端”。")
        sys.exit(1)

    server_process: subprocess.Popen[bytes] | None = None
    tunnel_process: subprocess.Popen[bytes] | None = None

    try:
        port = args.port
        if not local_server_ready(port):
            port = find_free_port(port)
        server_process = start_local_server(port)
        local_url = f"http://127.0.0.1:{port}/"

        print("[tunnel] 正在通过 localhost.run 建立公网隧道…")
        known_hosts = "NUL" if os.name == "nt" else "/dev/null"
        tunnel_process = subprocess.Popen(
            [
                ssh,
                "-o", "BatchMode=yes",
                "-o", "StrictHostKeyChecking=no",
                "-o", f"UserKnownHostsFile={known_hosts}",
                "-o", "ServerAliveInterval=30",
                "-o", "ExitOnForwardFailure=yes",
                "-R", f"80:127.0.0.1:{port}",
                "nokey@localhost.run",
            ],
            cwd=str(ROOT),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )

        if tunnel_process.stdout is None:
            raise RuntimeError("无法读取 SSH 隧道输出。")

        public_url: str | None = None
        recent_lines: list[str] = []

        def watch_output() -> None:
            nonlocal public_url
            if not tunnel_process or tunnel_process.stdout is None:
                return
            for raw_line in iter(tunnel_process.stdout.readline, b""):
                line = ANSI_RE.sub("", raw_line.decode("utf-8", errors="replace")).strip()
                if not line:
                    continue
                recent_lines.append(line)
                if len(recent_lines) > 8:
                    recent_lines.pop(0)
                match = PUBLIC_URL_RE.search(line)
                if match and public_url is None:
                    public_url = match.group(0)
                    print()
                    print("=" * 60)
                    print("  公网访问链接已生成")
                    print(f"  {public_url}")
                    print("  链接已复制到剪贴板；关闭本窗口后链接会失效。")
                    print("=" * 60)
                    copy_to_clipboard(public_url)
                    if not args.no_browser:
                        webbrowser.open(public_url)

        output_thread = threading.Thread(target=watch_output, daemon=True)
        output_thread.start()

        deadline = time.time() + 30
        while public_url is None and time.time() < deadline:
            if tunnel_process.poll() is not None:
                break
            time.sleep(0.25)

        if public_url is None:
            details = "\n".join(recent_lines[-5:])
            raise RuntimeError(f"未能生成公网地址，请检查网络连接。\n{details}")

        print("[tunnel] 公网共享运行中，按 Ctrl+C 停止。")
        tunnel_process.wait()
    except KeyboardInterrupt:
        print("\n[tunnel] 正在关闭公网共享…")
    except Exception as error:
        print(f"\n[错误] {error}")
        sys.exit(1)
    finally:
        if tunnel_process and tunnel_process.poll() is None:
            tunnel_process.terminate()
            try:
                tunnel_process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                tunnel_process.kill()
        if server_process and server_process.poll() is None:
            server_process.terminate()
            try:
                server_process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server_process.kill()
        print("[tunnel] 已停止。")


if __name__ == "__main__":
    main()
