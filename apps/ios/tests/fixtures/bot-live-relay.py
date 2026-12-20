#!/usr/bin/env python3
import argparse
import base64
import hashlib
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


TEAM = "64b5f1c2e4b0a1d2c3e4f5a6"
OWNER = "507f1f77bcf86cd799439011"
BOTS = (
    ("relay-fixture-iris", "Bot Íris", "02-leonardo", "Este é o chat da Íris."),
    ("relay-fixture-jasmim", "Bot Jasmim", "09-frida", "Este é o chat do Jasmim."),
)
CALLS = "/mexerica-voice/relay/calls"
STATE = "/__bot_call"
LIMITS = {"maxCallSeconds": 1800, "silenceSeconds": 60}
AUDIO = "pcm16-24k"


def fixture():
    responses = json.loads(Path(__file__).with_name("berga-responses.json").read_text())

    def answer(key, body):
        responses[key] = {"status": 200, "body": body}

    def listing(key, rows):
        answer(key, {"conversations": rows, "nextCursor": None, "hasMore": False})

    date = "2026-11-08T09:00:00Z"
    owned = {
        "teamId": TEAM, "createdAt": date, "lastActiveAt": date, "firstMessage": "",
        "isOwner": True, "readOnly": False, "canManage": True, "timelineEvents": [],
        "activitySeq": 0, "readSeq": 0,
    }
    bots, channels = [], []
    for bot, title, avatar, text in BOTS:
        channel = f"direct-{bot}"
        row = dict(owned, sessionId=bot, title=title, messageCount=0, avatar=avatar, agentRuntime="claude-code")
        bots.append(row)
        answer(f"GET /agent/conversations/{bot}", dict(row, messages=[]))
        face = {"id": bot, "name": title, "agent": {"avatar": avatar, "provider": "claude-code"}}
        row = dict(owned, sessionId=channel, title=title, kind="channel", group=False, messageCount=1, faces=[face])
        channels.append(row)
        message = {
            "id": f"post-{bot}", "role": "user", "parts": [{"type": "text", "text": text}],
            "createdAt": date, "metadata": {
                "version": 1, "sentAt": date,
                "sender": {"type": "user", "id": OWNER, "displayName": "Pessoa de exemplo"},
            },
        }
        answer(f"GET /agent/conversations/{channel}", dict(row, messages=[message], messagesFirstIndex=0))
        answer(f"GET /agent/conversations/{channel}/agents", {
            "agents": [{"sessionId": bot, "title": title, "ownerId": OWNER, "avatar": avatar}],
        })
        answer(f"POST /agent/conversations/{channel}/read", {"activitySeq": 0, "readSeq": 0})
    listing("GET /agent/conversations?bots=true", bots)
    listing("GET /agent/conversations?kind=channel", channels)
    answer("GET /mexerica-voice/capabilities", {"voice": {
        "version": 1, "call": ["speech"], "keys": ["openai"], "limits": LIMITS,
        "relay": {"protocol": 1, "audio": [AUDIO], "maxCallSeconds": 1800, "providers": ["openai"]},
    }})
    answer("GET /mexerica-voice/keys", {"keys": [
        {"provider": "openai", "last4": "DEMO", "status": "ok", "checkedAt": date},
    ]})
    return responses


class RelayServer(ThreadingHTTPServer):
    def __init__(self):
        super().__init__(("127.0.0.1", 0), Handler)
        self.responses = fixture()
        accounts = json.loads(Path(__file__).with_name("accounts-responses.json").read_text())
        self.authorization = "Bearer " + accounts["POST /auth/email/verify-code"]["body"]["token"]
        self.lock = threading.Lock()
        self.calls = {}
        self.releases = {}
        self.rejects = []
        self.order = BOTS
        self.reads = {}
        self.voice_offer = 0
        self.voice_keys = 0


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_args):
        pass

    def reply(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def reject(self, reason):
        with self.server.lock:
            self.server.rejects.append(reason)
        self.reply(400, {"error": {"code": "fixture_rejected"}})

    def valid_identity(self, query):
        consent = self.headers.get("x-mexerica-ai-consent-version")
        return (
            query.get("teamId") == [TEAM]
            and self.headers.get("Authorization") == self.server.authorization
            and bool(consent)
            and self.headers.get("x-nuphos-ai-consent-version") == consent
        )

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == STATE:
            with self.server.lock:
                result = {
                    "calls": list(self.server.calls.values()), "rejects": self.server.rejects,
                    "reads": self.server.reads, "voiceOffer": self.server.voice_offer, "voiceKeys": self.server.voice_keys,
                }
                return self.reply(200, result)
        if url.path.startswith(f"{CALLS}/"):
            return self.socket_upgrade(url)
        self.ordinary("GET", url)

    def do_POST(self):
        url = urlsplit(self.path)
        length = self.headers.get("Content-Length", "0")
        if not length.isdecimal() or int(length) > 65536:
            self.close_connection = True
            return self.reply(400, {})
        data = self.rfile.read(int(length))
        if url.path in (STATE, f"{STATE}/jasmim-first"):
            with self.server.lock:
                self.server.calls.clear()
                self.server.releases.clear()
                self.server.rejects.clear()
                self.server.order = BOTS if url.path == STATE else BOTS[::-1]
                self.server.reads.clear()
                self.server.voice_offer = 0
                self.server.voice_keys = 0
            return self.reply(200, {})
        if url.path == f"{STATE}/ready":
            with self.server.lock:
                call_id = next(reversed(self.server.calls), None)
                call = self.server.calls.get(call_id)
                if call and call["upgraded"] and not call["ready"]:
                    self.server.releases[call_id].set()
                    return self.reply(200, {})
            return self.reject("ready_without_socket")
        if url.path != CALLS:
            return self.ordinary("POST", url)
        if not self.valid_identity(parse_qs(url.query)):
            return self.reject("reservation_identity")
        try:
            body = json.loads(data)
        except (ValueError, UnicodeError):
            return self.reject("reservation_body")
        with self.server.lock:
            index = len(self.server.calls)
            order = self.server.order
            correct = (
                isinstance(body, dict) and index < len(order)
                and body.get("sessionId") == order[index][0] and body.get("provider") == "openai"
            )
            if correct:
                call_id = f"fixture-call-{index + 1}"
                self.server.calls[call_id] = {
                    "sessionId": order[index][0], "upgraded": False, "ready": False, "closed": False,
                }
                self.server.releases[call_id] = threading.Event()
        if not correct:
            return self.reject("reservation_target")
        self.reply(201, {"call": {"id": call_id, "protocol": 1, "audio": AUDIO, "limits": LIMITS}})

    def ordinary(self, method, url):
        key = f"{method} {url.path}"
        entry = None
        for name, values in reversed(list(parse_qs(url.query).items())):
            entry = self.server.responses.get(f"{key}?{name}={values[-1]}")
            if entry is not None:
                break
        if entry is None:
            entry = self.server.responses.get(key, {"status": 404, "body": {}})
        self.reply(entry["status"], entry["body"])
        if method == "GET" and entry["status"] == 200:
            self.record_read(url.path)

    def record_read(self, path):
        with self.server.lock:
            if path == "/mexerica-voice/capabilities":
                self.server.voice_offer += 1
            if path == "/mexerica-voice/keys":
                self.server.voice_keys += 1
            for bot, *_ in BOTS:
                prefix = "/agent/conversations/"
                field = {
                    f"{prefix}{bot}": "bot",
                    f"{prefix}direct-{bot}": "channel",
                    f"{prefix}direct-{bot}/agents": "members",
                }.get(path)
                if field is not None:
                    counts = self.server.reads.setdefault(bot, {})
                    counts[field] = counts.get(field, 0) + 1

    def socket_upgrade(self, url):
        if not self.valid_identity(parse_qs(url.query)):
            return self.reject("socket_identity")
        remainder = url.path.removeprefix(f"{CALLS}/").split("/")
        key = self.headers.get("Sec-WebSocket-Key")
        if len(remainder) != 2 or remainder[1] != "socket" or not key or self.headers.get("Upgrade", "").lower() != "websocket":
            return self.reject("socket_upgrade")
        call_id = remainder[0]
        with self.server.lock:
            call = self.server.calls.get(call_id)
            if call is None or call["upgraded"] or call_id != next(reversed(self.server.calls)):
                release = None
            else:
                release = self.server.releases[call_id]
                call["upgraded"] = True
        if release is None:
            return self.reject("socket_target")

        accept = hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()
        self.send_response(101)
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", base64.b64encode(accept).decode())
        self.end_headers()
        self.close_connection = True
        try:
            if not release.wait(15):
                return
            ready = json.dumps({"type": "ready", "limits": LIMITS}).encode()
            self.wfile.write(bytes((0x81, len(ready))) + ready)
            with self.server.lock:
                call["ready"] = True
            self.connection.settimeout(20)
            self.discard_frames()
        except (ConnectionError, TimeoutError):
            pass
        finally:
            with self.server.lock:
                call["closed"] = True

    def discard_frames(self):
        while header := self.rfile.read(2):
            if len(header) != 2:
                return
            kind, size = header[0] & 15, header[1] & 127
            if size == 126:
                size = int.from_bytes(self.rfile.read(2), "big")
            elif size == 127:
                return
            if not header[1] & 128 or not self.rfile.read(4):
                return
            self.rfile.read(size)
            if kind == 8:
                self.wfile.write(b"\x88\x00")
                return


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin-file", type=Path, required=True)
    args = parser.parse_args()
    with RelayServer() as server:
        host, port = server.server_address
        args.origin_file.write_text(f"http://{host}:{port}\n")
        server.serve_forever()
