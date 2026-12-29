#!/usr/bin/env bash
# O app publicado, assinado de verdade, guarda um segredo de teste; a versão seguinte lê sem o Mac perguntar?
set -uo pipefail
T="$RUNNER_TEMP/chaveiro"; mkdir -p "$T"; cd "$T"
cat > k.cjs <<'J'
const { createRequire } = require('module')
const [app, acao] = process.argv.slice(2)
const { AsyncEntry } = createRequire(app + '/Contents/Resources/app.asar/package.json')('@napi-rs/keyring')
const e = new AsyncEntry('ensaio.chaveiro.' + process.env.QUAL, 'pessoa')
const fim = (t) => { console.log(t); process.exit(0) }
;(acao === 'guardar' ? e.setPassword('segredo-de-teste').then(() => 'guardou') : e.getPassword().then((v) => (v === 'segredo-de-teste' ? 'leu' : 'veio ' + v))).then(fim, (x) => fim('erro ' + x.message))
J
roda() { : > saida.txt; ELECTRON_RUN_AS_NODE=1 QUAL="$1" "$2/Contents/MacOS/Mexerica" "$T/k.cjs" "$2" "$3" > saida.txt 2>/dev/null & local p=$!
  for _ in $(seq 30); do kill -0 $p 2>/dev/null || break; sleep 1; done
  if kill -9 $p 2>/dev/null; then echo 'o Mac PERGUNTOU'; else tail -1 saida.txt; fi; }
troca() { rm -rf "$T/$1/Mexerica.app"; mkdir -p "$T/$1"; ditto -x -k "$2" "$T/$1"; }
quem() { codesign -dvvv "$1" 2>&1 | grep -E '^(CDHash|Identifier)=' | tr '\n' ' '; codesign -dvvv "$1" 2>&1 | grep -q '^TeamIdentifier=not set' && echo 'sem equipe da Apple' || echo 'com equipe da Apple'; }
for v in 0.182.0 0.183.0; do gh release download "desktop-v$v" --repo "$GITHUB_REPOSITORY" --pattern "Mexerica-$v-arm64.zip" --clobber; done
echo "== publicado"; troca real Mexerica-0.182.0-arm64.zip; quem real/Mexerica.app
echo "0.182.0: $(roda real "$T/real/Mexerica.app" guardar)"; echo "0.182.0: $(roda real "$T/real/Mexerica.app" ler)"
troca real Mexerica-0.183.0-arm64.zip; quem real/Mexerica.app
A=$(roda real "$T/real/Mexerica.app" ler); echo "0.183.0: $A"
echo "== de teste, sem a Apple"; troca teste "$PROVA/0.185.0/Mexerica-0.185.0-arm64.zip"; quem teste/Mexerica.app
echo "0.185.0: $(roda teste "$T/teste/Mexerica.app" guardar)"; echo "0.185.0: $(roda teste "$T/teste/Mexerica.app" ler)"
troca teste "$PROVA/0.185.1/Mexerica-0.185.1-arm64.zip"; quem teste/Mexerica.app
echo "0.185.1: $(roda teste "$T/teste/Mexerica.app" ler)"
pkill -f SecurityAgent || true
[ "$A" = leu ] && echo "PASSOU: assinado pela Apple, o app novo lê sem perguntar"
