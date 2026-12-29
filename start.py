#!/usr/bin/env python3
"""本地启动器：仅绑定 127.0.0.1，不开放外网访问，无第三方依赖。

用法：
    python start.py [端口] [--open]

默认端口 8765；--open 会在服务就绪后自动打开系统默认浏览器。
同一端口若已有本服务在运行，则直接复用并（按需）打开浏览器；
若端口被其他程序占用，会给出明确提示而不是静默失败。
"""
import http.client
import http.server
import os
import socket
import sys
import threading
import webbrowser
from functools import partial

BASE = os.path.dirname(os.path.abspath(__file__))


def parse_args(argv):
    port, open_browser = 8765, False
    for a in argv:
        if a == '--open':
            open_browser = True
        elif a.isdigit() and 1 <= int(a) <= 65535:
            port = int(a)
    return port, open_browser


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False


def port_state(port):
    """返回 'ours'（家谱服务已在运行）/ 'other'（端口被别的程序占用）/ 'free'。"""
    try:
        conn = http.client.HTTPConnection('127.0.0.1', port, timeout=1.0)
        conn.request('GET', '/sw.js')
        resp = conn.getresponse()
        body = resp.read(4096).decode('utf-8', 'ignore')
        conn.close()
        return 'ours' if 'family-tree-local' in body else 'other'
    except Exception:
        pass
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.settimeout(0.4)
            return 'other' if s.connect_ex(('127.0.0.1', port)) == 0 else 'free'
    except OSError:
        return 'free'


def main(argv):
    port, open_browser = parse_args(argv)
    url = f'http://127.0.0.1:{port}/'
    state = port_state(port)

    if state == 'ours':
        print(f'家谱本地服务已在运行：{url}')
        if open_browser:
            webbrowser.open(url)
        return 0

    if state == 'other':
        print(f'端口 {port} 已被其他程序占用，无法启动家谱本地服务。')
        print('请关闭占用该端口的程序后重试，或改用其他端口（例如：python start.py 8766 --open）。')
        return 1

    try:
        httpd = Server(('127.0.0.1', port), partial(QuietHandler, directory=BASE))
    except OSError as exc:
        print(f'无法监听 {url}：{exc}')
        return 1

    print(f'家谱本地服务已启动：{url}')
    print('请保持本窗口开启；关闭窗口或按 Ctrl+C 即停止服务。')
    print('此服务仅监听本机 127.0.0.1，数据保存在本机浏览器，不联网、不上传。')
    sys.stdout.flush()

    if open_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print('\n服务已停止。')
    finally:
        httpd.server_close()
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
