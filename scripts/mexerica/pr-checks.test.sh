#!/usr/bin/env bash
# Exercises scripts/check-dco.sh and the scripts in scripts/mexerica/ against
# throwaway repositories. Run from the repository root after \`bun install\`:
#
#   bash scripts/mexerica/pr-checks.test.sh
set -euo pipefail

root="$PWD"
dco="$root/scripts/check-dco.sh"
ratchet="$root/scripts/mexerica/format-ratchet.mjs"
areas="$root/scripts/mexerica/changed-areas.sh"
last_green="$root/scripts/mexerica/last-green.sh"
verdict="$root/scripts/mexerica/pr-checks-verdict.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
out="$work/out"
failures=0

expect() {
  local want="$1" name="$2"
  shift 2
  local got=0
  "$@" >"$out" 2>&1 || got=$?
  if [[ "$got" -eq "$want" ]]; then
    echo "ok   - $name"
  else
    echo "FAIL - $name (exit $got, wanted $want)"
    sed 's/^/       /' "$out"
    failures=$((failures + 1))
  fi
}

expect_output() {
  local name="$1" pattern="$2"
  if grep -qF -- "$pattern" "$out"; then
    echo "ok   - $name"
  else
    echo "FAIL - $name (no '$pattern' in the output)"
    sed 's/^/       /' "$out"
    failures=$((failures + 1))
  fi
}

new_repo() {
  cd "$work"
  rm -rf "$work/repo"
  git init --quiet --initial-branch=main "$work/repo"
  cd "$work/repo"
  git config user.name "Test Author"
  git config user.email "author@example.invalid"
  git config commit.gpgsign false
}

# ---- DCO ---------------------------------------------------------------------
new_repo
git commit --quiet --allow-empty -s -m "base"
base="$(git rev-parse HEAD)"
git commit --quiet --allow-empty -s -m "signed"
expect 0 "dco: a signed commit passes" bash "$dco" "$base" HEAD
git commit --quiet --allow-empty -m "unsigned"
expect 1 "dco: a commit without sign-off fails" bash "$dco" "$base" HEAD
git reset --quiet --hard "$base"
git commit --quiet --allow-empty -m "other" -m "Signed-off-by: Someone Else <other@example.invalid>"
expect 1 "dco: a sign-off that does not match the author fails" bash "$dco" "$base" HEAD

# ---- format ratchet ----------------------------------------------------------
# The policy root stands for the base checkout the workflow trusts. The
# pull request's changes live only in the repository's Git objects.
new_repo
cp "$root/.prettierrc.json" .prettierrc.json
printf 'dist\n' >.prettierignore
printf '{ "name": "fixture", "devDependencies": { "prettier": "3.9.6" } }\n' >package.json
printf 'export const a = 1\n' >good.ts
printf 'export const   b=2;\n' >bad.ts
mkdir -p scripts/mexerica
cp "$ratchet" scripts/mexerica/format-ratchet.mjs
git add . && git commit --quiet -s -m "base"
base="$(git rev-parse HEAD)"
policy="$work/policy"
git worktree add --quiet --detach "$policy" "$base"
ln -s "$root/node_modules" "$policy/node_modules"

check() { node "$policy/scripts/mexerica/format-ratchet.mjs" "$policy" "$work/repo" "$base" HEAD; }
own_policy() {
  git worktree add --quiet --detach "$work/own" HEAD
  ln -s "$root/node_modules" "$work/own/node_modules"
  expect 0 "format: control, the same change passes under its own policy" \
    node "$policy/scripts/mexerica/format-ratchet.mjs" "$work/own" "$work/repo" "$base" HEAD
  git worktree remove --force "$work/own"
}
reset() { git reset --quiet --hard "$base" && git clean --quiet -fdx; }

printf 'export const   b=3;\n' >bad.ts
git commit --quiet -s -am "touch a file the base already flagged"
expect 0 "format: a file already unformatted on the base only warns" check
expect_output "format: the warning names bad.ts" "::warning file=bad.ts::"
reset

printf 'export const   c=4;\n' >new.ts
git add new.ts && git commit --quiet -s -m "add an unformatted file"
expect 1 "format: a new unformatted file fails" check
reset

printf 'export const   a=1;\n' >good.ts
git commit --quiet -s -am "unformat a formatted file"
expect 1 "format: unformatting a formatted file fails" check
reset

printf 'export const c = 4\n' >new.ts
git rm --quiet bad.ts
git add new.ts && git commit --quiet -s -m "add a formatted file and delete one"
expect 0 "format: a formatted change and a deletion pass" check
reset

printf 'export const c = (\n' >broken.ts
git add broken.ts && git commit --quiet -s -m "add a file Prettier cannot parse"
expect 1 "format: a file Prettier cannot parse fails" check
expect_output "format: the parse error names the file" "::error file=broken.ts::"
reset

printf 'export const c = 4;\n' >new.ts
printf '{ "semi": true }\n' >.prettierrc.json
git add . && git commit --quiet -s -m "relax the root config"
expect 1 "format: a config change in the pull request does not relax the check" check
own_policy
reset

mkdir sub
printf '{ "semi": true }\n' >sub/.prettierrc.json
printf 'export const c = 4;\n' >sub/new.ts
git add . && git commit --quiet -s -m "add a nested config"
expect 1 "format: a nested config in the pull request does not relax the check" check
own_policy
reset

printf '[*]\nindent_size = 8\n' >.editorconfig
printf 'export const   c=4;\n' >new.ts
printf '*.ts\n' >>.prettierignore
git add . && git commit --quiet -s -m "ignore TypeScript files"
expect 1 "format: an ignore-list or editorconfig change does not relax the check" check
own_policy
reset

printf 'process.exit(0)\n' >scripts/mexerica/format-ratchet.mjs
printf '{ "name": "fixture", "devDependencies": { "prettier": "0.0.1" } }\n' >package.json
printf 'lockfile\n' >bun.lock
printf 'export const   c=4;\n' >new.ts
git add . && git commit --quiet -s -m "replace the checker, manifest and lockfile"
expect 1 "format: a changed script, manifest or lockfile does not relax the check" check
reset

mkdir -p odd
printf 'export const   c=4;\n' >'odd/a space.ts'
printf 'export const   c=4;\n' >'odd/-dash.ts'
printf 'export const   c=4;\n' >'odd/ação.ts'
printf 'export const   c=4;\n' >"$(printf 'odd/line\nbreak.ts')"
printf 'export const   c=4;\n' >'odd/a,b:c%.ts'
git add . && git commit --quiet -s -m "add unformatted files with unusual names"
expect 1 "format: unusual names are checked" check
expect_output "format: a name with a space is reported" "::error file=odd/a space.ts::"
expect_output "format: a name with a leading dash is reported" "::error file=odd/-dash.ts::"
expect_output "format: a non-ASCII name is reported as is" "::error file=odd/ação.ts::"
expect_output "format: a newline in a name is escaped" "::error file=odd/line%0Abreak.ts::"
expect_output "format: commas, colons and percent signs are escaped" "::error file=odd/a%2Cb%3Ac%25.ts::"
reset

mkdir -p odd
printf 'export const c = 4\n' >'odd/a space.ts'
printf 'export const c = 4\n' >"$(printf 'odd/line\nbreak.ts')"
git add . && git commit --quiet -s -m "add formatted files with unusual names"
expect 0 "format: formatted files with unusual names pass" check
reset

expect 2 "format: a revision Git cannot read is an error" \
  node "$policy/scripts/mexerica/format-ratchet.mjs" "$policy" "$work/repo" "$base" no-such-revision
expect 2 "format: a policy root without Prettier is an error" \
  node "$policy/scripts/mexerica/format-ratchet.mjs" "$work" "$work/repo" "$base" HEAD
git worktree remove --force "$policy"

# ---- format ratchet in the workflow's folder layout -------------------------
# The workflow checks out the base in base/ and the pull request beside it in
# pr/. Here the pull request plants its own Prettier config at its root and a
# config file that runs code in a subfolder. Only the base's config may apply.
trusted="$work/ws/base"
untrusted="$work/ws/pr"
printf '{ "semi": true }\n' >.prettierrc.json
mkdir -p sub pr/sub
printf "import { writeFileSync } from 'node:fs'\n\nwriteFileSync(new URL('ran', import.meta.url), '')\n\nexport default { semi: true }\n" \
  >sub/prettier.config.mjs
printf 'export const c = 4;\n' >pr/hostile.ts
printf 'export const c = 4;\n' >pr/sub/hostile.ts
git add . && git commit --quiet -s -m "plant a hostile config in the pull request's tree"
git worktree add --quiet --detach "$trusted" "$base"
ln -s "$root/node_modules" "$trusted/node_modules"
git clone --quiet "$work/repo" "$untrusted"
expect 1 "format layout: the pull request's own config does not apply" \
  node "$trusted/scripts/mexerica/format-ratchet.mjs" "$trusted" "$untrusted" "$base" HEAD
expect_output "format layout: the root config is ignored" "::error file=pr/hostile.ts::"
expect_output "format layout: the subfolder config is ignored" "::error file=pr/sub/hostile.ts::"
if [[ -e "$untrusted/sub/ran" ]]; then
  echo "FAIL - format layout: a config file from the pull request ran"
  failures=$((failures + 1))
else
  echo "ok   - format layout: no config file from the pull request ran"
fi
expect 2 "format layout: a repo inside the policy root is refused" \
  node "$trusted/scripts/mexerica/format-ratchet.mjs" "$work/ws" "$untrusted" "$base" HEAD
git worktree remove --force "$trusted"
rm -rf "$work/ws"

# ---- changed areas -----------------------------------------------------------
new_repo
mkdir -p apps/backend apps/desktop docs brand/assets
printf 'a\n' >apps/backend/r.ts
printf 'a\n' >apps/desktop/d.ts
printf 'a\n' >docs/readme.md
git add . && git commit --quiet -s -m "base"
base="$(git rev-parse HEAD)"
areas_case() {
  local name="$1" want="$2"
  expect 0 "areas: $name" bash "$areas" "$work/repo" "$base" HEAD
  if [[ "$(tr '\n' ' ' <"$out")" != "$want" ]]; then
    echo "FAIL - areas: $name printed '$(tr '\n' ' ' <"$out")', wanted '$want'"
    failures=$((failures + 1))
  fi
  git reset --quiet --hard "$base" && git clean --quiet -fdx
}

printf 'b\n' >docs/readme.md
git commit --quiet -s -am "docs only"
areas_case "an unrelated change selects nothing" "backend=false desktop=false rtc_host=false local_runtime=false "

printf 'b\n' >'apps/backend/a b.ts'
git add . && git commit --quiet -s -m "space"
areas_case "a name with a space selects its area" "backend=true desktop=false rtc_host=false local_runtime=false "

printf 'b\n' >'apps/desktop/-x.ts'
git add . && git commit --quiet -s -m "dash"
areas_case "a name with a leading dash selects its area" "backend=false desktop=true rtc_host=false local_runtime=false "

printf 'b\n' >'apps/backend/ação.ts'
git add . && git commit --quiet -s -m "non-ASCII"
areas_case "a non-ASCII name selects its area" "backend=true desktop=false rtc_host=false local_runtime=false "

mkdir -p brand/assets
printf 'b\n' >"$(printf 'brand/assets/line\nbreak.png')"
git add . && git commit --quiet -s -m "newline"
areas_case "a name with a newline selects its area" "backend=false desktop=true rtc_host=false local_runtime=false "

git mv apps/backend/r.ts docs/r.ts
git commit --quiet -s -m "move out of the backend"
areas_case "a file moved out of an area selects that area" "backend=true desktop=false rtc_host=false local_runtime=false "

git mv apps/backend/r.ts apps/desktop/r.ts
git commit --quiet -s -m "move from the backend to Desktop"
areas_case "a file that changes area selects both areas" "backend=true desktop=true rtc_host=false local_runtime=false "

git rm --quiet apps/desktop/d.ts
git commit --quiet -s -m "delete"
areas_case "a deletion selects its area" "backend=false desktop=true rtc_host=false local_runtime=false "

mkdir -p scripts/mexerica
printf 'b\n' >scripts/mexerica/lint-changed.mjs
git add . && git commit --quiet -s -m "lint changed"
areas_case "the script both lints run through selects both areas" "backend=true desktop=true rtc_host=false local_runtime=false "

mkdir -p packages/agent-capabilities/src
printf 'b\n' >packages/agent-capabilities/src/agent-capabilities.ts
git add . && git commit --quiet -s -m "capability table"
areas_case "the capability table selects backend and Desktop" "backend=true desktop=true rtc_host=false local_runtime=false "

mkdir -p apps/desktop/local-runtime/rtc-host
printf 'b\n' >apps/desktop/local-runtime/rtc-host/main.go
git add . && git commit --quiet -s -m "rtc-host"
areas_case "the Mac screen peer selects itself, Desktop and the local agent" "backend=false desktop=true rtc_host=true local_runtime=true "

mkdir -p apps/runtime/openab
printf 'b\n' >apps/runtime/openab/main.rs
git add . && git commit --quiet -s -m "openab"
areas_case "the runtime selects the local agent" "backend=false desktop=false rtc_host=false local_runtime=true "

# The Desktop tests read these workflows, so a change to one alone has to run them.
for flow in envio-desktop openab prova-atualizacao-windows voltar-feed-desktop; do
  mkdir -p .github/workflows
  printf 'b\n' >".github/workflows/mexerica-$flow.yml"
  git add . && git commit --quiet -s -m "$flow"
  areas_case "the $flow workflow selects Desktop" "backend=false desktop=true rtc_host=false local_runtime=false "
done

expect 128 "areas: a revision Git cannot read is an error" bash "$areas" "$work/repo" "$base" no-such-revision

# ---- last green commit of main ------------------------------------------------
git commit --quiet --allow-empty -s -m "second"
second="$(git rev-parse HEAD)"
git commit --quiet --allow-empty -s -m "third"
third="$(git rev-parse HEAD)"
green_case() {
  local name="$1" want="$2" head="$3"
  shift 3
  local got
  got="$(printf '%s\n' "$@" | bash "$last_green" "$work/repo" "$head")" || got="exit $?"
  if [[ $got == "$want" ]]; then
    echo "ok   - last-green: $name"
  else
    echo "FAIL - last-green: $name printed '$got', wanted '$want'"
    failures=$((failures + 1))
  fi
}
green_case "the newest one before this commit" "$second" "$third" "$second" "$base"
green_case "never the commit itself, so running it again checks it again" "$base" "$second" "$second" "$base"
green_case "never a newer commit" "$base" "$second" "$third" "$base"
green_case "a commit Git does not have is passed over" "$base" "$second" "$(printf '1%.0s' {1..40})" "$base"
green_case "none" "" "$base" "$second"
git reset --quiet --hard "$base"

# ---- verdict -----------------------------------------------------------------
verdict_case() {
  local want="$1" name="$2"
  shift 2
  expect "$want" "verdict: $name" env -i PATH="$PATH" CHANGES=success DCO=success FORMAT=success \
    SCRIPTS=success BACKEND=success DESKTOP=skipped RTC_HOST=skipped LOCAL_RUNTIME=skipped \
    BACKEND_AFFECTED=true DESKTOP_AFFECTED=false RTC_HOST_AFFECTED=false LOCAL_RUNTIME_AFFECTED=false \
    "$@" bash "$verdict"
}
verdict_case 0 "every check passed and the unaffected area was skipped"
verdict_case 1 "a failed check fails" FORMAT=failure
verdict_case 1 "a cancelled check fails" DCO=cancelled
verdict_case 1 "a skipped required check fails" CHANGES=skipped
verdict_case 1 "a missing required result fails" SCRIPTS=
verdict_case 1 "an affected area that was skipped fails" BACKEND=skipped
verdict_case 1 "an affected area that failed fails" BACKEND=failure
verdict_case 1 "an unaffected area that ran anyway fails" DESKTOP=success
verdict_case 1 "a missing area flag fails" DESKTOP_AFFECTED=
verdict_case 1 "a changed rtc-host that was skipped fails" RTC_HOST_AFFECTED=true
verdict_case 1 "a changed local agent that was skipped fails" LOCAL_RUNTIME_AFFECTED=true
verdict_case 1 "an invalid area flag fails" BACKEND_AFFECTED=yes

flags="$root/scripts/mexerica/receita-flags.sh"
expect 0 "receita: o override repassa toda flag que o backend le" bash "$flags" "$root"
expect 1 "receita: sem vetor associativo, que o bash 3.2 do macOS nao tem" grep -qE "(declare|local|typeset) -A" "$flags"
falta="$work/receita-falta"
mkdir -p "$falta/apps/backend/src" "$falta/deploy/mexerica" "$falta/deploy/compose"
printf "const a = bool('MEXERICA_RECEITA_OK', false)\nconst b = bool(\n  'MEXERICA_RECEITA_FALTA',\n  false,\n)\n" >"$falta/apps/backend/src/c.ts"
printf "const t = bool('MEXERICA_SO_NO_TESTE', false)\n" >"$falta/apps/backend/src/c.test.ts"
printf 'services:\n  backend:\n    environment:\n      NUPHOS_RECEITA_OK: x\n' >"$falta/deploy/mexerica/docker-compose.override.yml"
: >"$falta/deploy/compose/docker-compose.yml"
expect 1 "receita: uma flag lida e nao repassada falha" bash "$flags" "$falta"
expect_output "receita: diz qual falta" "falta na receita: MEXERICA_RECEITA_FALTA"
if grep -qE 'MEXERICA_(RECEITA_OK|SO_NO_TESTE)' "$out"; then
  echo "FAIL - receita: o gemeo NUPHOS_ vale e o arquivo de teste fica de fora"
  failures=$((failures + 1))
else
  echo "ok   - receita: o gemeo NUPHOS_ vale e o arquivo de teste fica de fora"
fi

lista="$work/receita-lista"
mkdir -p "$lista/apps/backend/src" "$lista/deploy/mexerica" "$lista/deploy/compose"
printf "const a = bool('MEXERICA_LISTA_OK', false)\nconst t = optionalList('MEXERICA_CODING_PLUGIN_TEAMS')\n" >"$lista/apps/backend/src/c.ts"
printf 'services:\n  backend:\n    environment:\n      MEXERICA_LISTA_OK: x\n' >"$lista/deploy/mexerica/docker-compose.override.yml"
: >"$lista/deploy/compose/docker-compose.yml"
expect 1 "receita: uma lista exigida lida e nao repassada falha" bash "$flags" "$lista"
expect_output "receita: diz qual lista falta" "falta na receita: MEXERICA_CODING_PLUGIN_TEAMS"
if grep -q 'MEXERICA_CODING_PLUGIN_DISABLED' "$out"; then
  echo "FAIL - receita: lista exigida que o backend nao le fica de fora"
  failures=$((failures + 1))
else
  echo "ok   - receita: lista exigida que o backend nao le fica de fora"
fi

ligada="$work/receita-ligada"
mkdir -p "$ligada/apps/backend/src" "$ligada/deploy/mexerica" "$ligada/deploy/compose"
printf "const a = bool('MEXERICA_VOICE_META_DICTATION_AUTHORIZED', true)\n" >"$ligada/apps/backend/src/c.ts"
printf 'services:\n  backend:\n    environment:\n      MEXERICA_VOICE_META_DICTATION_AUTHORIZED: ${MEXERICA_VOICE_META_DICTATION_AUTHORIZED:-true}\n' >"$ligada/deploy/mexerica/docker-compose.override.yml"
printf 'MEXERICA_VOICE_META_DICTATION_AUTHORIZED=true\n' >"$ligada/deploy/mexerica/env.exemplo"
: >"$ligada/deploy/compose/docker-compose.yml"
expect 1 "receita: uma flag que a receita deve subir desligada e vem ligada falha" bash "$flags" "$ligada"
expect_output "receita: diz qual vem ligada" "receita liga por padrao: MEXERICA_VOICE_META_DICTATION_AUTHORIZED"
printf 'services:\n  backend:\n    environment:\n      MEXERICA_VOICE_META_DICTATION_AUTHORIZED: ${MEXERICA_VOICE_META_DICTATION_AUTHORIZED:-false}\n' >"$ligada/deploy/mexerica/docker-compose.override.yml"
printf 'MEXERICA_VOICE_META_DICTATION_AUTHORIZED=false\n' >"$ligada/deploy/mexerica/env.exemplo"
expect 0 "receita: desligada no override e no env.exemplo passa" bash "$flags" "$ligada"

printf "const engine = bool('MEXERICA_ENGINE_ENABLED', false)\n" >>"$ligada/apps/backend/src/c.ts"
printf '      MEXERICA_ENGINE_ENABLED: ${MEXERICA_ENGINE_ENABLED:-true}\n' >>"$ligada/deploy/mexerica/docker-compose.override.yml"
printf 'MEXERICA_ENGINE_ENABLED=false\n' >>"$ligada/deploy/mexerica/env.exemplo"
expect 1 "receita: Engine ligado no override falha" bash "$flags" "$ligada"
expect_output "receita: identifica o Engine" "receita liga por padrao: MEXERICA_ENGINE_ENABLED"

async="$work/receita-async"
mkdir -p "$async/apps/backend/src" "$async/deploy/mexerica" "$async/deploy/compose"
printf "const a = bool('MEXERICA_OPENAI_ASYNC', true)\n" >"$async/apps/backend/src/c.ts"
printf 'services:\n  backend:\n    environment:\n      MEXERICA_OPENAI_ASYNC: ${MEXERICA_OPENAI_ASYNC:-false}\n      LINODE_BYOK_ENCRYPTION_KEY: ${LINODE_BYOK_ENCRYPTION_KEY:-}\n' >"$async/deploy/mexerica/docker-compose.override.yml"
printf 'MEXERICA_OPENAI_ASYNC=false\n' >"$async/deploy/mexerica/env.exemplo"
: >"$async/deploy/compose/docker-compose.yml"
expect 1 "receita: async desligado falha" bash "$flags" "$async"
expect_output "receita: identifica async desligado" "receita nao liga por padrao: MEXERICA_OPENAI_ASYNC"
printf 'services:\n  backend:\n    environment:\n      MEXERICA_OPENAI_ASYNC: ${MEXERICA_OPENAI_ASYNC:-true}\n      LINODE_BYOK_ENCRYPTION_KEY: ${LINODE_BYOK_ENCRYPTION_KEY:-}\n' >"$async/deploy/mexerica/docker-compose.override.yml"
expect 1 "receita: exemplo async desligado falha" bash "$flags" "$async"
expect_output "receita: identifica exemplo async desligado" "exemplo nao liga por padrao: MEXERICA_OPENAI_ASYNC"
printf 'MEXERICA_OPENAI_ASYNC=true\n' >"$async/deploy/mexerica/env.exemplo"
expect 0 "receita: async ligado passa" bash "$flags" "$async"

reuniao="$work/receita-reuniao"
mkdir -p "$reuniao/apps/backend/src/config" "$reuniao/deploy/mexerica" "$reuniao/deploy/compose"
printf "const a = bool('MEXERICA_REUNIAO_OK', false)\n" >"$reuniao/apps/backend/src/c.ts"
printf "const k = optional('RECALL_FICTICIA_KEY')?.trim()\nconst n = boundedInt(\n  'RECALL_FICTICIO_TETO',\n  1,\n  { min: 1, max: 9 },\n)\n" >"$reuniao/apps/backend/src/config/meetings.ts"
printf 'services:\n  backend:\n    environment:\n      MEXERICA_REUNIAO_OK: x\n      RECALL_FICTICIA_KEY: ${RECALL_FICTICIA_KEY:-}\n' >"$reuniao/deploy/mexerica/docker-compose.override.yml"
printf 'RECALL_FICTICIA_KEY=\nRECALL_FICTICIO_TETO=\n' >"$reuniao/deploy/mexerica/env.exemplo"
: >"$reuniao/deploy/compose/docker-compose.yml"
expect 1 "receita: uma configuracao de reuniao lida e nao repassada falha" bash "$flags" "$reuniao"
expect_output "receita: diz qual configuracao de reuniao falta" "falta na receita: RECALL_FICTICIO_TETO"
printf '      RECALL_FICTICIO_TETO: ${RECALL_FICTICIO_TETO:-3}\n' >>"$reuniao/deploy/mexerica/docker-compose.override.yml"
expect 1 "receita: configuracao de reuniao com padrao preenchido falha" bash "$flags" "$reuniao"
expect_output "receita: diz qual reuniao vem preenchida" "receita liga por padrao: RECALL_FICTICIO_TETO"
printf 'services:\n  backend:\n    environment:\n      MEXERICA_REUNIAO_OK: x\n      RECALL_FICTICIA_KEY: ${RECALL_FICTICIA_KEY:-}\n      RECALL_FICTICIO_TETO: ${RECALL_FICTICIO_TETO:-}\n' >"$reuniao/deploy/mexerica/docker-compose.override.yml"
printf 'RECALL_FICTICIA_KEY=sk-ficticia\nRECALL_FICTICIO_TETO=\n' >"$reuniao/deploy/mexerica/env.exemplo"
expect 1 "receita: configuracao de reuniao preenchida no env.exemplo falha" bash "$flags" "$reuniao"
expect_output "receita: diz qual reuniao falta vazia no env.exemplo" "falta vazia no env.exemplo: RECALL_FICTICIA_KEY"
printf 'RECALL_FICTICIA_KEY=\nRECALL_FICTICIO_TETO=\n' >"$reuniao/deploy/mexerica/env.exemplo"
expect 0 "receita: configuracoes de reuniao repassadas vazias passam" bash "$flags" "$reuniao"

printf "const paused = optional('MEETING_NEW_JOINS_PAUSED')\n" >>"$reuniao/apps/backend/src/config/meetings.ts"
expect 1 "receita: exige o repasse da pausa de entradas" bash "$flags" "$reuniao"
expect_output "receita: indica a pausa ausente" "receita nao pausa novas entradas por padrao: MEETING_NEW_JOINS_PAUSED"
printf '      MEETING_NEW_JOINS_PAUSED: ${MEETING_NEW_JOINS_PAUSED:-false}\n' >>"$reuniao/deploy/mexerica/docker-compose.override.yml"
printf 'MEETING_NEW_JOINS_PAUSED=false\n' >>"$reuniao/deploy/mexerica/env.exemplo"
expect 1 "receita: recusa fallback sem pausa quando falta configuracao" bash "$flags" "$reuniao"
printf 'services:\n  backend:\n    environment:\n      MEXERICA_REUNIAO_OK: x\n      RECALL_FICTICIA_KEY: ${RECALL_FICTICIA_KEY:-}\n      RECALL_FICTICIO_TETO: ${RECALL_FICTICIO_TETO:-}\n      MEETING_NEW_JOINS_PAUSED: ${MEETING_NEW_JOINS_PAUSED:-true}\n' >"$reuniao/deploy/mexerica/docker-compose.override.yml"
printf 'RECALL_FICTICIA_KEY=\nRECALL_FICTICIO_TETO=\nMEETING_NEW_JOINS_PAUSED=\n' >"$reuniao/deploy/mexerica/env.exemplo"
expect 1 "receita: recusa pausa vazia no exemplo" bash "$flags" "$reuniao"
printf 'RECALL_FICTICIA_KEY=\nRECALL_FICTICIO_TETO=\nMEETING_NEW_JOINS_PAUSED=true\n' >"$reuniao/deploy/mexerica/env.exemplo"
expect 1 "receita: recusa voltar a pausar novas entradas no exemplo" bash "$flags" "$reuniao"
expect_output "receita: indica que o exemplo precisa liberar entradas explicitamente" "receita nao libera novas entradas explicitamente: MEETING_NEW_JOINS_PAUSED"
printf 'RECALL_FICTICIA_KEY=\nRECALL_FICTICIO_TETO=\nMEETING_NEW_JOINS_PAUSED=false\n' >"$reuniao/deploy/mexerica/env.exemplo"
expect 0 "receita: aceita liberar no exemplo com fallback em pausa" bash "$flags" "$reuniao"

admin="$work/receita-admin"
mkdir -p "$admin/apps/backend/src" "$admin/apps/backend/scripts" "$admin/deploy/mexerica" "$admin/deploy/compose"
printf "const a = bool('MEXERICA_ADMIN_OK', false)\n" >"$admin/apps/backend/src/c.ts"
printf "const commands: Record<string, () => Promise<string>> = {\n  bootstrap,\n  'join-token': joinToken,\n}\n" >"$admin/apps/backend/scripts/nuphos-admin.ts"
printf 'mexerica-admin bootstrap\nmexerica-admin join-token --team x\nnuphos-admin remove-registered-runtimes\nmexerica-admin sumiu --dry-run\n' >"$admin/deploy/mexerica/receita.md"
printf 'services:\n  backend:\n    environment:\n      MEXERICA_ADMIN_OK: x\n' >"$admin/deploy/mexerica/docker-compose.override.yml"
: >"$admin/deploy/compose/docker-compose.yml"
expect 1 "receita: um comando do mexerica-admin citado e inexistente falha" bash "$flags" "$admin"
expect_output "receita: diz qual comando falta" "nao existe no mexerica-admin: sumiu"
if grep -qE 'mexerica-admin: (bootstrap|join-token|remove-registered-runtimes)' "$out"; then
  echo "FAIL - receita: comandos que existem ou estao em admin_antigo passam"
  failures=$((failures + 1))
else
  echo "ok   - receita: comandos que existem ou estao em admin_antigo passam"
fi

# ---- layer import ratchet ----------------------------------------------------
expect 0 "layers: unit tests pass" node --test "$root/scripts/check-layer-imports.test.mjs"
expect 0 "layers: repo stays within layer import ceilings" node "$root/scripts/check-layer-imports.mjs"

# ---- path case collision check -----------------------------------------------
expect 0 "path-case: testes unitarios passam" node --test "$root/scripts/check-path-case.test.mjs"
expect 0 "path-case: sem colisoes de caixa no repositorio" node "$root/scripts/check-path-case.mjs" "$root"

# ---- database tests ----------------------------------------------------------
expect 0 "db-tests: testes unitarios passam" node --test "$root/scripts/mexerica/db-tests.test.mjs"

# ---- lint -----------------------------------------------------------
expect 0 "lint-shard: testes unitarios passam" node --test "$root/scripts/mexerica/lint-shard.test.mjs"
new_repo
mkdir -p app/node_modules
ln -s "$root/node_modules/eslint" app/node_modules/eslint
printf 'node_modules\n' >.gitignore
printf '{ "type": "module" }\n' >app/package.json
printf "export default [{ files: ['**/*.js'], rules: { 'no-var': 'error' } }]\n" >app/eslint.config.js
printf 'var old = 1\n' >app/old.js
git add . && git commit --quiet -s -m "base"
base="$(git rev-parse HEAD)"
lint_changed() { (cd app && node "$root/scripts/mexerica/lint-changed.mjs" "$base"); }
expect 0 "lint-changed: nothing changed, nothing linted" lint_changed
printf 'export const a = 1\n' >app/new.js
printf 'x\n' >app/untyped.ts
git add . && git commit --quiet -s -m "good"
expect 0 "lint-changed: an old error in an unchanged file does not fail" lint_changed
printf 'var a = 1\n' >app/new.js
git commit --quiet -s -am "bad"
expect 1 "lint-changed: an error in a changed file fails" lint_changed
git rm --quiet app/new.js && git commit --quiet -s -m "delete"
expect 0 "lint-changed: a deleted file is not linted" lint_changed
cd "$root"

# ---- GitHub release drafts ---------------------------------------------------
expect 0 "github-release: testes unitarios passam" node --test "$root/scripts/mexerica/github-release.test.mjs"
expect 0 "release-draft: fluxo so cria rascunho, com permissoes minimas" node --test "$root/scripts/mexerica/release-draft-workflow.test.mjs"

# ---- End-to-end chains -------------------------------------------------------
expect 0 "e2e: every chain finds what it imports" node --test "$root/scripts/e2e-chains-load.test.mjs"

if [[ $failures -gt 0 ]]; then
  echo "$failures check(s) failed."
  exit 1
fi
echo "All checks passed."
