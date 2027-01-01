#!/bin/sh
# Ensaia trocar.py com Podman e APIs de mentira: troca, volta, versao que nao sobe e versao que
# cai depois de pronta, com pedidos correndo o tempo todo. Nao usa nada do servidor de verdade.
set -eu
AQUI=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d)
N=ensaio-troca
CADDY=docker.io/library/caddy:2.11.9-alpine
# ENSAIO_PODMAN="--root /pasta --runroot /outra" ensaia com os conteineres guardados em outro lugar.
podman() { command podman ${ENSAIO_PODMAN:-} "$@"; }
OPCOES=$(v=; for x in ${ENSAIO_PODMAN:-}; do printf '%s"%s"' "$v" "$x"; v=,; done)
limpa() {
  podman rm --force --depend --time 0 "$N-net" >/dev/null 2>&1 || true
  rm -rf "$D"
}
limpa
mkdir -p "$D"
trap limpa EXIT
cat > "$D/api.py" <<'PY'
import http.server, os, signal, sys, threading, time
modo, versao, saindo, nasceu = os.environ.get('MODO', ''), os.environ['VERSAO'], False, time.time()
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def do_GET(self):
        ok = modo != 'nunca' and not (modo == 'cai' and time.time() - nasceu > 9)
        code = 503 if self.path == '/health/ready' and (saindo or not ok) else 200
        corpo = (versao + ' ' + os.environ['HOSTNAME']).encode()
        self.send_response(code); self.send_header('Content-Length', str(len(corpo))); self.end_headers(); self.wfile.write(corpo)
    def log_message(self, *a): pass
class S(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
s = S(('127.0.0.1', int(os.environ['PORT'])), H)
def sai(*_):
    global saindo
    saindo = True
    threading.Timer(4, s.shutdown).start()
signal.signal(signal.SIGTERM, sai)
s.serve_forever()
PY
printf 'FROM docker.io/library/python:3.13-alpine\nARG V\nARG M\nENV VERSAO=$V MODO=$M\nCOPY api.py /\nCMD ["python3","-u","/api.py"]\n' > "$D/Containerfile"
podman build -q --no-cache --build-arg V=v1 --build-arg M= -t "$N:v1" "$D" >/dev/null
podman build -q --no-cache --build-arg V=v2 --build-arg M= -t "$N:v2" "$D" >/dev/null
podman build -q --no-cache --build-arg V=v3 --build-arg M=nunca -t "$N:v3" "$D" >/dev/null
podman build -q --no-cache --build-arg V=v4 --build-arg M=cai -t "$N:v4" "$D" >/dev/null
cat > "$D/troca.json" <<J
{"api":"$N","proxy":"$N-proxy","portas":[3001,3002,3003,3004,3005],"prontaSegundos":10,"saidaSegundos":10,"observaSegundos":8,"memoriaLivreMb":200,"estado":"$D/estado","opcoesPodman":[$OPCOES]}
J
export TROCA_CONFIG="$D/troca.json"
T="python3 $AQUI/trocar.py"
$T proxy > "$D/Caddyfile"
podman run -d --name "$N-net" --network bridge docker.io/library/python:3.13-alpine sleep 9999 >/dev/null
podman run -d --name "$N-proxy" --network "container:$N-net" -v "$D/Caddyfile:/etc/caddy/Caddyfile:ro,Z" "$CADDY" >/dev/null
podman run -d --name "$N-primeira" --network "container:$N-net" --label "org.mexerica.troca=$N" \
  --label org.mexerica.troca.porta=3001 -e PORT=3001 -e HOSTNAME=primeira -e "SEGREDO=com espaco" "$N:v1" >/dev/null
cat > "$D/cliente.py" <<'PY'
import collections, http.client, time
c, fim = collections.Counter(), None
import os
while not os.path.exists('/tmp/fim'):
    try:
        h = http.client.HTTPConnection('127.0.0.1', 3000, timeout=15); h.request('GET', '/'); r = h.getresponse(); b = r.read().decode(); h.close()
        c[str(r.status) + ' ' + (b.split() or ['-'])[0]] += 1
    except Exception as e: c[type(e).__name__] += 1
    time.sleep(0.01)
print(dict(c))
PY
podman cp "$D/cliente.py" "$N-net:/cliente.py"
agora() { podman exec "$N-net" python3 -c "import urllib.request as u;print(u.urlopen('http://127.0.0.1:3000/').read().decode().split()[0])"; }
confere() { [ "$(agora)" = "$1" ] && echo "PASSA $2" || { echo "FALHA $2: atende $(agora), devia ser $1"; exit 1; }; }
sleep 3
podman exec "$N-net" python3 /cliente.py > "$D/pedidos" & P=$!
$T estado; confere v1 inicio
$T trocar "$N:v2"; confere v2 troca
$T voltar; confere v1 volta
if $T trocar "$N:v3"; then echo "FALHA versao que nao sobe"; exit 1; fi; confere v1 "versao que nao sobe"
if $T trocar "$N:v4"; then echo "FALHA versao que cai"; exit 1; fi; confere v1 "versao que cai depois de pronta"
if $T trocar "$N:nao-existe"; then exit 1; fi; confere v1 "imagem ausente"
podman exec "$(podman ps -q --filter "label=org.mexerica.troca=$N")" printenv SEGREDO | grep -qx 'com espaco' && echo "PASSA configuracao mantida"
quantas() { podman ps -q --filter "label=org.mexerica.troca=$N" | wc -l; }
tem() { [ "$(quantas)" = "$1" ] && echo "PASSA $2" || { echo "FALHA $2: $(quantas) no ar, deviam ser $1"; exit 1; }; }
$T copias 4; tem 4 "de 1 para 4"
if $T copias 5; then echo "FALHA porta livre usada"; exit 1; fi; tem 4 "porta da troca guardada"
$T trocar "$N:v2"; tem 4 "troca com 4"; confere v2 "troca com 4"
$T voltar; tem 4 "volta com 4"; confere v1 "volta com 4"
avisos() { grep -c "recebe o aviso" "$D/cortada"; }
# Mata o comando no meio da troca para $1, assim que `$2` responder $3.
corta() {
  $T trocar "$1" > "$D/cortada" & C=$!
  n=0; until [ "$($2)" = "$3" ]; do n=$((n + 1)); [ $n -lt 600 ] || { echo "FALHA a troca nao chegou a $2 $3"; exit 1; }; sleep 0.1; done
  kill -9 $C; wait $C 2>/dev/null || true
}
corta "$N:v2" avisos 2; $T trocar "$N:v2"; tem 4 "termina a troca cortada na saida"; confere v2 "termina a troca cortada na saida"
corta "$N:v1" avisos 1; $T trocar "$N:v2"; tem 4 "desfaz a troca cortada na saida"; confere v2 "desfaz a troca cortada na saida"
corta "$N:v1" quantas 5; $T trocar "$N:v2"; tem 4 "desfaz a troca cortada na subida"; confere v2 "desfaz a troca cortada na subida"
$T trocar "$N:v1"; confere v1 "de volta a v1"
$T copias 1; tem 1 "de 4 para 1"
$T estado
podman exec "$N-net" touch /tmp/fim; wait $P
echo "pedidos: $(cat "$D/pedidos")"
! grep -qE "[45][0-9][0-9] |Error|Timeout|Refused|Disconnected" "$D/pedidos" && echo "PASSA nenhum pedido recusado"
sed 's/"prontaSegundos":10/"prontaSegundos":0/' "$D/troca.json" > "$D/sem-tempo.json"
if TROCA_CONFIG="$D/sem-tempo.json" $T direto; then echo "FALHA direto sem ficar pronta"; exit 1; fi
sleep 2; confere v1 "proxy volta quando a direta nao fica pronta"
D0=$(date +%s); $T direto; confere v1 "caminho direto, $(($(date +%s) - D0)) s"
[ -z "$(podman ps -q --filter "name=^$N-proxy$")" ] && echo "PASSA proxy parado"
