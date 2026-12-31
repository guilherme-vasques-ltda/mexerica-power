"""server.py <responses.json> <request log> <AI consent version>: answers the app on port 8899
with the UI tests' made-up data, and logs whether each request carried a session."""
import http.server
import json
import sys
import urllib.parse

responses = json.load(open(sys.argv[1]))
log = sys.argv[2]
responses["GET /auth/me"] = {
    "body": {"id": "507f1f77bcf86cd799439011", "email": "ana@example.com", "name": "Ana Example", "username": "ana", "avatarURL": ""}
}
responses["GET /auth/ai-consent"] = {"body": {"version": sys.argv[3], "accepted": True}}


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def answer(self):
        self.rfile.read(int(self.headers.get("content-length") or 0))
        url = urllib.parse.urlparse(self.path)
        key = f"{self.command} {url.path}"
        queried = [responses.get(f"{key}?{name}={value}") for name, value in urllib.parse.parse_qsl(url.query)]
        found = next(filter(None, queried), None) or responses.get(key) or {"status": 404, "body": {"error": {"message": "Not found"}}}
        body = json.dumps(found["body"]).encode()
        with open(log, "a") as lines:
            lines.write(f"{key} {'signed-in' if self.headers.get('authorization') else 'signed-out'}\n")
        self.send_response(found.get("status", 200))
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = answer

    def log_message(self, *_):
        pass


http.server.ThreadingHTTPServer(("127.0.0.1", 8899), Handler).serve_forever()
