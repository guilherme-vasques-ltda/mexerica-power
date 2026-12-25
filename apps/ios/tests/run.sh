#!/bin/bash
# Proof branch only: the app of this commit against two real servers of ours, started here with an empty database and made-up data.
set -uo pipefail
cd "$(dirname "$0")/.."; ios=$PWD; repo=$(cd ../.. && pwd)
ANTIGO=fa6cfc46440214041a85cad02e9adb5e8d2a5857; NOVO=0485de1cb6cfb6db4ae3b27dd6945b390c93520d
out=$(mktemp -d); w=$(mktemp -d); derived=$(mktemp -d)
say() { echo "$(date +%T) $*"; }
limit() { local s=$1; shift; perl -e 'alarm shift; exec @ARGV or die' "$s" "$@"; }
finish() { tar -C "$out" --exclude build.log --exclude testes.log -czf "$out.tgz" .; echo "INICIO-CAPTURAS"; base64 -b 120 -i "$out.tgz"; echo; echo "FIM-CAPTURAS"; }
trap finish EXIT
say "antigo $ANTIGO novo $NOVO"
( limit 2400 xcodebuild build-for-testing -project nuphos-ios.xcodeproj -scheme nuphos-ios -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$derived" ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= > "$out/build.log" 2>&1; echo $? > "$w/build" ) &
construindo=$!
npm i -g bun@1.4.5 > "$w/bun.log" 2>&1; say "bun $(bun --version)"
export HOMEBREW_NO_AUTO_UPDATE=1; brew tap mongodb/brew > "$w/brew.log" 2>&1; brew trust mongodb/brew >> "$w/brew.log" 2>&1; brew install mongodb-community@8.0 >> "$w/brew.log" 2>&1
export PATH="$(brew --prefix)/opt/mongodb-community@8.0/bin:$PATH"; command -v mongod || { say "sem mongod"; tail -15 "$w/brew.log"; }
mkdir "$w/db"; mongod --replSet rs0 --dbpath "$w/db" --bind_ip 127.0.0.1 --port 27017 --fork --logpath "$w/mongo.log" | tail -1
sleep 3
sobe() { # nome sha porta-do-servidor porta-do-espelho
  local d="$w/$1"; git clone -q --filter=blob:none --no-checkout https://github.com/guilherme-vasques-ltda/mexerica-power.git "$d" && git -C "$d" checkout -q "$2" || return 1
  ( cd "$d" && bun install --frozen-lockfile > "$w/$1-raiz.log" 2>&1; cd apps/backend && bun install --frozen-lockfile > "$w/$1-deps.log" 2>&1 || tail -5 "$w/$1-deps.log" )
  cp "$ios/tests/servidor-semeia.ts" "$d/apps/backend/"
  export MONGODB_URI="mongodb://127.0.0.1:27017/?replicaSet=rs0" MONGODB_DB="ensaio_$1" PORT=$3 NODE_ENV=development MEXERICA_JWT_SECRET=$(openssl rand -hex 32) \
    MEXERICA_AUTH_BASE_URL="http://127.0.0.1:$4" MEXERICA_LOCAL_STACK=true
  ( cd "$d/apps/backend" && exec bun run src/index.ts > "$out/servidor-$1.log" 2>&1 ) &
  for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$3/" && break; sleep 2; done
  ( cd "$d/apps/backend" && limit 60 bun run servidor-semeia.ts )
  bun run "$ios/tests/servidor-espelho.ts" "http://127.0.0.1:$3" "$4" "$out/pedidos-$1.txt" > /dev/null 2>&1 &
  sleep 2; say "$1 $(git -C "$d" rev-parse HEAD) $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$4/health")"
}
api() { curl -s -m 20 -X "$1" "$B$2" -H "authorization: Bearer $T" -H 'x-mexerica-ai-consent-version: 2026-11-23' -H 'content-type: application/json' ${3:+-d "$3"}; }
dados() {
  B=http://127.0.0.1:$1
  T=$(curl -s -X POST "$B/auth/password/sign-in" -H 'content-type: application/json' -d '{"email":"ana@loja-exemplo.com.br","password":"senha-de-ensaio-123"}' | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d.get("token") or d.get("accessToken") or "")')
  say "entrada: ${#T} letras"
  api GET /teams | head -c 200; echo
  local e=$(api POST /teams '{"name":"Loja da Ana"}'); echo "$e" | head -c 200; echo
  local t=$(api GET /teams | python3 -c 'import json,sys
d=json.load(sys.stdin); l=d if isinstance(d,list) else d.get("teams") or d.get("items") or []
print((l[-1].get("id") or l[-1].get("_id")) if l else "")')
  local b=$(api POST "/agent/bots?teamId=$t" '{"title":"Financeiro","avatar":"02-leonardo","agentRuntime":"claude-code"}'); echo "bot $b" | head -c 300; echo
  local bot=$(echo "$b" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("sessionId",""))')
  local c=$(api POST "/agent/channels?teamId=$t" '{"group":true,"title":"Canal da loja"}' | python3 -c 'import json,sys;print(json.load(sys.stdin).get("sessionId",""))')
  api POST "/agent/conversations/$c/channel-messages?teamId=$t" '{"text":"Bom dia da loja","id":"'$(uuidgen | tr A-Z a-z)'"}' | head -c 200; echo
  say "equipe $t bot $bot canal $c"
}
git -C "$repo" rev-parse HEAD
mongosh --version > /dev/null 2>&1 || brew install mongosh >> "$w/brew.log" 2>&1
mongosh --quiet --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'; sleep 5
sobe antigo "$ANTIGO" 3101 4101; dados 4101
sobe novo "$NOVO" 3102 4102; dados 4102
tail -5 "$out/servidor-antigo.log" "$out/servidor-novo.log" | cut -c1-300
wait $construindo; say "build $(cat "$w/build")"
[ "$(cat "$w/build")" = 0 ] || { grep -E 'error:' "$out/build.log" | sort -u | head; exit 1; }
sdk=$(xcrun --sdk iphonesimulator --show-sdk-version)
runtime=$(xcrun simctl list runtimes | grep -F "iOS $sdk" | grep -oE 'com.apple.CoreSimulator.SimRuntime.iOS-[0-9-]+$' | tail -1)
id=$(xcrun simctl create prova com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro "$runtime")
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
limit 60 xcrun simctl boot "$id"; limit 600 xcrun simctl bootstatus "$id" -b > /dev/null; say "boot $?"
status=0
for t in testOldServer testNewServer; do
  xcrun simctl uninstall "$id" computer.mexerica.appios 2>/dev/null; xcrun simctl keychain "$id" reset
  TEST_RUNNER_NUPHOS_SHOTS="$out" limit 1200 xcodebuild test-without-building -project nuphos-ios.xcodeproj -scheme nuphos-ios \
    -destination "id=$id" -derivedDataPath "$derived" -parallel-testing-enabled NO -only-testing:nuphos-iosUITests/ProvaServidorUITests/$t >> "$out/testes.log" 2>&1
  s=$?; say "$t $s"; [ $s = 0 ] || status=$s
done
grep -E "Test Case .*(passed|failed)|PROVA |error:" "$out/testes.log" | cut -c1-260
for n in antigo novo; do echo "== $n: pedidos do app por resposta"; awk '{print $3}' "$out/pedidos-$n.txt" | sort | uniq -c; grep -vE '^[A-Z]+ [^ ]+ [23]' "$out/pedidos-$n.txt" | cut -c1-260 | sort | uniq -c | sort -rn | head -60; done
exit "$status"
