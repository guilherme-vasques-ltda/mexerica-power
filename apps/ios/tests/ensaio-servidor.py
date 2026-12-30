import json,sys,http.server,urllib.parse
R=json.load(open(sys.argv[1])); log=open(sys.argv[2],'a',buffering=1)
R['GET /auth/me']={'status':200,'body':{'id':'507f1f77bcf86cd799439011','email':'ana@example.com','name':'Ana Example','username':'ana','avatarUrl':'','avatarURL':''}}
R['GET /auth/ai-consent']={'status':200,'body':{'version':sys.argv[3],'accepted':True}}
class H(http.server.BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def go(self):
        n=int(self.headers.get('content-length') or 0); self.rfile.read(n)
        u=urllib.parse.urlparse(self.path); k=f'{self.command} {u.path}'
        e=None
        for a,b in reversed(urllib.parse.parse_qsl(u.query)): e=e or R.get(f'{k}?{a}={b}')
        e=e or R.get(k); s=e.get('status',200) if e else 404
        b=json.dumps(e['body'] if e else {'error':{'message':'nada'}}).encode()
        log.write(f"{s} {k} conta={'sim' if self.headers.get('authorization') else 'nao'}\n")
        self.send_response(s); self.send_header('content-type','application/json'); self.send_header('content-length',str(len(b))); self.end_headers(); self.wfile.write(b)
    do_GET=do_POST=do_PUT=do_PATCH=do_DELETE=go
    def log_message(self,*a): pass
http.server.ThreadingHTTPServer(('127.0.0.1',8899),H).serve_forever()
