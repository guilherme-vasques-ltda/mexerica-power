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
verdict="$root/scripts/mexerica/pr-checks-verdict.sh"
pr_verdict="$root/scripts/mexerica/pr-verdict.sh"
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
areas_case "an unrelated change selects nothing" "backend=false desktop=false "

printf 'b\n' >'apps/backend/a b.ts'
git add . && git commit --quiet -s -m "space"
areas_case "a name with a space selects its area" "backend=true desktop=false "

printf 'b\n' >'apps/desktop/-x.ts'
git add . && git commit --quiet -s -m "dash"
areas_case "a name with a leading dash selects its area" "backend=false desktop=true "

printf 'b\n' >'apps/backend/ação.ts'
git add . && git commit --quiet -s -m "non-ASCII"
areas_case "a non-ASCII name selects its area" "backend=true desktop=false "

mkdir -p brand/assets
printf 'b\n' >"$(printf 'brand/assets/line\nbreak.png')"
git add . && git commit --quiet -s -m "newline"
areas_case "a name with a newline selects its area" "backend=false desktop=true "

git mv apps/backend/r.ts docs/r.ts
git commit --quiet -s -m "move out of the backend"
areas_case "a file moved out of an area selects that area" "backend=true desktop=false "

git mv apps/backend/r.ts apps/desktop/r.ts
git commit --quiet -s -m "move from the backend to Desktop"
areas_case "a file that changes area selects both areas" "backend=true desktop=true "

git rm --quiet apps/desktop/d.ts
git commit --quiet -s -m "delete"
areas_case "a deletion selects its area" "backend=false desktop=true "

expect 128 "areas: a revision Git cannot read is an error" bash "$areas" "$work/repo" "$base" no-such-revision

# ---- verdict -----------------------------------------------------------------
verdict_case() {
  local want="$1" name="$2"
  shift 2
  expect "$want" "verdict: $name" env -i PATH="$PATH" CHANGES=success DCO=success FORMAT=success \
    SCRIPTS=success BACKEND=success DESKTOP=skipped BACKEND_AFFECTED=true DESKTOP_AFFECTED=false \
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
verdict_case 1 "an invalid area flag fails" BACKEND_AFFECTED=yes

# ---- PR verdict --------------------------------------------------------------
head1=1111111111111111111111111111111111111111
head2=2222222222222222222222222222222222222222
base1=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
base2=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
printf '%s\n' apps/backend/a.ts >"$work/plain-paths"
review() { printf '{"login":"%s","state":"%s","commit_id":"%s","admin":%s}' "$@"; }
echo '[]' >"$work/no-reviews"
echo "[$(review owner APPROVED "$head1" true)]" >"$work/admin-approved"
echo "[$(review dev APPROVED "$head1" false)]" >"$work/member-approved"
echo "[$(review owner APPROVED "$head2" true)]" >"$work/old-head-approved"
echo "[$(review owner APPROVED "$head1" true),$(review owner CHANGES_REQUESTED "$head1" true)]" >"$work/approval-withdrawn"
echo "[$(review owner APPROVED "$head1" true),$(review owner COMMENTED "$head1" true)]" >"$work/approved-then-commented"
echo "[$(review owner DISMISSED "$head1" true),$(review owner APPROVED "$head1" true)]" >"$work/approved-after-dismissal"
printf '%s\n' apps/backend/a.ts .github/workflows/mexerica-pr-checks.yml >"$work/github-paths"
pr_verdict_case() {
  local want="$1" name="$2"
  shift 2
  expect "$want" "pr verdict: $name" env -i PATH="$PATH" \
    CHECKS_WORKFLOW_ID=7 RUN_WORKFLOW_ID=7 RUN_PATH=.github/workflows/mexerica-pr-checks.yml \
    RUN_EVENT=pull_request RUN_HEAD_SHA="$head1" RUN_HEAD_REPO=org/repo \
    PR_HEAD_SHA="$head1" PR_BASE_SHA="$base1" PR_HEAD_REPO=org/repo \
    PR_HEAD_SHA_NOW="$head1" PR_BASE_SHA_NOW="$base1" PR_STATE_NOW=open \
    RUN_CONCLUSION=success OK_JOB=success \
    CHANGED_PATHS="$work/plain-paths" PATHS_COMPLETE=true REVIEWS="$work/no-reviews" \
    "$@" bash "$pr_verdict"
}
pr_verdict_case 0 "a passing run of main's checks on the head passes"
pr_verdict_case 1 "a run from another workflow file fails" RUN_PATH=.github/workflows/other.yml
pr_verdict_case 1 "a run from another event fails" RUN_EVENT=push
pr_verdict_case 1 "a run on an older head fails" RUN_HEAD_SHA="$head2"
pr_verdict_case 1 "a missing head fails" RUN_HEAD_SHA= PR_HEAD_SHA= PR_HEAD_SHA_NOW=
pr_verdict_case 1 "a head that is not a commit id fails" RUN_HEAD_SHA=abc PR_HEAD_SHA=abc PR_HEAD_SHA_NOW=abc
pr_verdict_case 1 "a head that moved while judged fails" PR_HEAD_SHA_NOW="$head2"
pr_verdict_case 1 "a head that moved fails even when approved" PR_HEAD_SHA_NOW="$head2" REVIEWS="$work/admin-approved"
pr_verdict_case 1 "a base that moved while judged fails" PR_BASE_SHA_NOW="$base2"
pr_verdict_case 1 "a pull request closed while judged fails" PR_STATE_NOW=closed
pr_verdict_case 1 "a run of another workflow id fails" RUN_WORKFLOW_ID=8
pr_verdict_case 1 "a run of code from another repository fails" RUN_HEAD_REPO=fork/repo
pr_verdict_case 0 "a fork pull request checked from its fork passes" RUN_HEAD_REPO=fork/repo PR_HEAD_REPO=fork/repo
pr_verdict_case 1 "a failed run fails" RUN_CONCLUSION=failure
pr_verdict_case 1 "a failed ok job fails" OK_JOB=failure
pr_verdict_case 1 "a missing ok job fails" OK_JOB=
pr_verdict_case 1 "a change to .github/ without approval fails" CHANGED_PATHS="$work/github-paths"
expect_output "pr verdict: says why a .github/ change fails" "a repository admin must approve its head"
pr_verdict_case 0 "a change to .github/ approved on the head passes" CHANGED_PATHS="$work/github-paths" REVIEWS="$work/admin-approved"
pr_verdict_case 1 "an incomplete file list without approval fails" PATHS_COMPLETE=false
pr_verdict_case 1 "an empty file list path without approval fails" CHANGED_PATHS=
gh_change() { pr_verdict_case "$1" "$2" CHANGED_PATHS="$work/github-paths" REVIEWS="$3"; }
gh_change 1 "a non-admin approval does not count" "$work/member-approved"
gh_change 1 "an approval of an older head does not count" "$work/old-head-approved"
gh_change 1 "an approval later replaced by a change request does not count" "$work/approval-withdrawn"
gh_change 0 "a comment after an approval keeps it" "$work/approved-then-commented"
gh_change 0 "an approval after a dismissal counts" "$work/approved-after-dismissal"
gh_change 1 "a missing review list does not count" "$work/no-such-file"
pr_verdict_case 1 "a missing file list without approval fails" CHANGED_PATHS="$work/no-such-file"
pr_verdict_case 0 "an incomplete file list approved on the head passes" PATHS_COMPLETE=false REVIEWS="$work/admin-approved"
pr_verdict_case 1 "approval does not excuse a failed run" REVIEWS="$work/admin-approved" OK_JOB=failure

# ---- PR verdict facts ----------------------------------------------------------
# A stand-in for gh that answers from fixtures. The pull request is read twice;
# PR_MOVES makes the second read return a newer head, as if a push landed while
# the facts were gathered. Any other request fails, so the paths can only come
# from comparing the exact base and head first read.
facts="$root/scripts/mexerica/pr-verdict-facts.sh"
mkdir -p "$work/bin"
cat >"$work/bin/gh" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
shift # api
path="" jq_expr=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --paginate) ;;
    --jq) jq_expr="$2"; shift ;;
    *) path="$1" ;;
  esac
  shift
done
pr() { printf '{"state":"open","base":{"ref":"main","sha":"%s"},"head":{"sha":"%s","repo":{"full_name":"org/repo"}}}' "$BASE1" "$1"; }
case "$path" in
  repos/org/repo/pulls/5)
    n="$(cat "$FIXTURES/reads" 2>/dev/null || echo 0)"; echo $((n + 1)) >"$FIXTURES/reads"
    if [[ $n -ge 1 && -n ${PR_MOVES:-} ]]; then body="$(pr "$HEAD2")"; else body="$(pr "$HEAD1")"; fi ;;
  repos/org/repo/actions/workflows/mexerica-pr-checks.yml) body='{"id":7}' ;;
  "repos/org/repo/actions/workflows/7/runs?event=pull_request&head_sha=$HEAD1&per_page=1")
    body="{\"workflow_runs\":[{\"id\":99,\"run_attempt\":1,\"workflow_id\":7,\"path\":\"${RUN_PATH_JSON:-.github/workflows/mexerica-pr-checks.yml}\",\"event\":\"pull_request\",\"head_sha\":\"$HEAD1\",\"head_repository\":{\"full_name\":\"org/repo\"},\"conclusion\":\"success\"}]}" ;;
  "repos/org/repo/actions/runs/99/attempts/1/jobs?per_page=100")
    body='{"jobs":[{"name":"Mexerica PR checks ok","conclusion":"success"}]}' ;;
  "repos/org/repo/compare/$BASE1...$HEAD1") body='{"files":[{"filename":"apps/backend/a.ts"}]}' ;;
  "repos/org/repo/pulls/5/reviews?per_page=100")
    body="[{\"user\":{\"login\":\"owner\"},\"state\":\"APPROVED\",\"commit_id\":\"$HEAD1\"}]" ;;
  repos/org/repo/collaborators/owner/permission)
    [[ -z ${PERMISSION_FAILS:-} ]] || exit 1
    body='{"permission":"admin","role_name":"admin"}' ;;
  *) echo "unexpected request: $path" >&2; exit 1 ;;
esac
if [[ -n $jq_expr ]]; then jq -r "$jq_expr" <<<"$body"; else echo "$body"; fi
STUB
chmod +x "$work/bin/gh"
judge_facts() {
  rm -f "$work/reads"
  env -i PATH="$work/bin:$PATH" FIXTURES="$work" BASE1="$base1" HEAD1="$head1" HEAD2="$head2" \
    REPO=org/repo PR_NUMBER=5 OUT="$work" "$@" bash "$facts" >"$work/facts" || return
  local found
  mapfile -t found <"$work/facts"
  env -i PATH="$PATH" "${found[@]}" bash "$pr_verdict"
}
expect 0 "pr verdict facts: a pull request that stays put passes" judge_facts
expect 1 "pr verdict facts: a head pushed while gathering fails" judge_facts PR_MOVES=1
expect_output "pr verdict facts: says the head moved" "the pull request's head moved from '$head1' to '$head2'"
expect 1 "pr verdict facts: a failed permission lookup stops the gathering" judge_facts PERMISSION_FAILS=1
expect_output "pr verdict facts: names the reviewer whose permission failed" "Could not read the permission of reviewer owner"
expect 1 "pr verdict facts: a value with a line break stops the gathering" judge_facts 'RUN_PATH_JSON=x\nOK_JOB=success'
expect_output "pr verdict facts: names the fact with a line break" "A fact holds a line break: RUN_PATH"

# The Decide step of the workflow, run without pipefail so it stays right
# under any shell the step could get.
decide_step="$(awk '/- name: Decide/{f=1} f && /run: \|/{r=1; next} r && /^      - /{exit} r' \
  "$root/.github/workflows/mexerica-pr-verdict.yml" | sed 's/^          //')"
decide() {
  local scripts="$work/decide/scripts/mexerica"
  mkdir -p "$scripts" && printf 'exit %s\n' "$1" >"$scripts/pr-verdict.sh"
  : >"$work/decide/output"
  (cd "$work/decide" && RUNNER_TEMP="$work/decide" GITHUB_OUTPUT="$work/decide/output" \
    bash --noprofile --norc -e -c "$decide_step")
  cat "$work/decide/output"
}
expect 0 "pr verdict decide: a passing verdict posts success" decide 0
expect_output "pr verdict decide: says success" "conclusion=success"
expect 0 "pr verdict decide: a failing verdict posts failure" decide 1
expect_output "pr verdict decide: says failure" "conclusion=failure"

flags="$root/scripts/mexerica/receita-flags.sh"
expect 0 "receita: o override repassa toda flag que o backend le" bash "$flags" "$root"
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
printf "const a = bool('MEXERICA_BERGA_AUTOPILOT_AUTO', true)\n" >"$ligada/apps/backend/src/c.ts"
printf 'services:\n  backend:\n    environment:\n      MEXERICA_BERGA_AUTOPILOT_AUTO: ${MEXERICA_BERGA_AUTOPILOT_AUTO:-true}\n' >"$ligada/deploy/mexerica/docker-compose.override.yml"
printf 'MEXERICA_BERGA_AUTOPILOT_AUTO=true\n' >"$ligada/deploy/mexerica/env.exemplo"
: >"$ligada/deploy/compose/docker-compose.yml"
expect 1 "receita: uma flag que a receita deve subir desligada e vem ligada falha" bash "$flags" "$ligada"
expect_output "receita: diz qual vem ligada" "receita liga por padrao: MEXERICA_BERGA_AUTOPILOT_AUTO"
printf 'services:\n  backend:\n    environment:\n      MEXERICA_BERGA_AUTOPILOT_AUTO: ${MEXERICA_BERGA_AUTOPILOT_AUTO:-false}\n' >"$ligada/deploy/mexerica/docker-compose.override.yml"
printf 'MEXERICA_BERGA_AUTOPILOT_AUTO=false\n' >"$ligada/deploy/mexerica/env.exemplo"
expect 0 "receita: desligada no override e no env.exemplo passa" bash "$flags" "$ligada"

printf "const engine = bool('MEXERICA_ENGINE_ENABLED', false)\n" >>"$ligada/apps/backend/src/c.ts"
printf '      MEXERICA_ENGINE_ENABLED: ${MEXERICA_ENGINE_ENABLED:-true}\n' >>"$ligada/deploy/mexerica/docker-compose.override.yml"
printf 'MEXERICA_ENGINE_ENABLED=false\n' >>"$ligada/deploy/mexerica/env.exemplo"
expect 1 "receita: Engine ligado no override falha" bash "$flags" "$ligada"
expect_output "receita: identifica o Engine" "receita liga por padrao: MEXERICA_ENGINE_ENABLED"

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
printf 'MEETING_NEW_JOINS_PAUSED=true\n' >>"$reuniao/deploy/mexerica/env.exemplo"
expect 1 "receita: recusa pausa desativada no override" bash "$flags" "$reuniao"
printf 'services:\n  backend:\n    environment:\n      MEXERICA_REUNIAO_OK: x\n      RECALL_FICTICIA_KEY: ${RECALL_FICTICIA_KEY:-}\n      RECALL_FICTICIO_TETO: ${RECALL_FICTICIO_TETO:-}\n      MEETING_NEW_JOINS_PAUSED: ${MEETING_NEW_JOINS_PAUSED:-true}\n' >"$reuniao/deploy/mexerica/docker-compose.override.yml"
printf 'RECALL_FICTICIA_KEY=\nRECALL_FICTICIO_TETO=\nMEETING_NEW_JOINS_PAUSED=\n' >"$reuniao/deploy/mexerica/env.exemplo"
expect 1 "receita: recusa pausa vazia no exemplo" bash "$flags" "$reuniao"
printf 'RECALL_FICTICIA_KEY=\nRECALL_FICTICIO_TETO=\nMEETING_NEW_JOINS_PAUSED=true\n' >"$reuniao/deploy/mexerica/env.exemplo"
expect 0 "receita: aceita pausa por padrao no override e no exemplo" bash "$flags" "$reuniao"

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

# ---- visible branding --------------------------------------------------------
brand="$root/scripts/mexerica/visible-brand.mjs"
brand_baseline="scripts/mexerica/visible-brand-baseline.json"
expect 0 "visible brand: scanner unit tests" node --test "$root/scripts/mexerica/visible-brand.test.mjs"
expect 0 "visible brand: audit the tracked production tree" node "$brand" --check

new_repo
policy="$work/brand-policy"
mkdir -p "$policy/scripts/mexerica" scripts/mexerica
cp "$root"/scripts/mexerica/visible-brand*.mjs "$policy/scripts/mexerica/"
ln -s "$root/node_modules" "$policy/node_modules"
while IFS= read -r path; do
  mkdir -p "$(dirname "$path")"
  cp "$root/$path" "$path"
done < <(cd "$root" && node --input-type=module -e 'import {contractPaths} from "./scripts/mexerica/visible-brand-contracts.mjs"; console.log(contractPaths.join("\n"))')
brand="$policy/scripts/mexerica/visible-brand.mjs"
welcome="apps/desktop/src/Welcome.tsx"
printf '<h1>Open Mexerica</h1>\n' >"$welcome"
printf '{"version":1,"entries":[]}\n' >"$brand_baseline"
cp "$brand_baseline" "$policy/$brand_baseline"
commit_brand() { git add -A && git commit --quiet -s -m "$1"; }
check_brand() { node "$brand" --repo "$work/repo" --diff "$base" HEAD; }
commit_brand "clean base"
base="$(git rev-parse HEAD)"

printf 'const key = "NUPHOS_API_URL"\n' >>"$welcome"
commit_brand "technical key"
expect 0 "visible brand: clean tree and a technical key pass" check_brand
printf '<h1>Open Nuphos</h1>\n' >"$welcome"
commit_brand "new visible copy"
expect 1 "visible brand: new product copy fails" check_brand
expect_output "visible brand: identifies the rule and path" "file=$welcome,line=1,col=5::VB001"

cat >"$brand_baseline" <<'JSON'
{"version":1,"entries":[{"rule":"VB001","path":"apps/desktop/src/Welcome.tsx","context":"JSX.h1.text","value":"Open Nuphos","count":1,"issue":"MEP-19","reason":"Existing fixture copy."}]}
JSON
printf 'process.exit(0)\n' >scripts/mexerica/visible-brand.mjs
commit_brand "self-approved leak and patched scanner"
expect 1 "visible brand: the head cannot approve its own leak" check_brand
expect_output "visible brand: rejects the added exception" "Unauthorized baseline change"
cp "$brand_baseline" "$policy/$brand_baseline"
base="$(git rev-parse HEAD)"

printf '\n<h1>Open Nuphos</h1>\n' >"$welcome"
commit_brand "shift reviewed occurrence"
expect 0 "visible brand: reviewed occurrence may shift lines" check_brand
printf 'const a = <h1>Open Nuphos</h1>\nconst b = <h1>Open Nuphos</h1>\n' >"$welcome"
commit_brand "duplicate reviewed occurrence"
expect 1 "visible brand: duplicate debt fails" check_brand
sed 's/"count":1/"count":2/' "$policy/$brand_baseline" >"$brand_baseline"
commit_brand "increase reviewed count"
expect 1 "visible brand: raising the approved count fails" check_brand
expect_output "visible brand: reports an unauthorized increase" "Unauthorized baseline change"
cp "$policy/$brand_baseline" "$brand_baseline"
printf '<Button title="Open Nuphos" />\n' >"$welcome"
commit_brand "move legacy copy into a new sink"
expect 1 "visible brand: moving copy to another sink fails" check_brand
printf '<h1>Open Nuphos<a href="https://nuphos.ai">Help</a></h1>\n' >"$welcome"
commit_brand "add destination to debt file"
expect 1 "visible brand: approved copy cannot mask a new destination" check_brand
expect_output "visible brand: reports inherited destination" "VB002"
printf '<h1>Open Nuphos</h1>\n' >"$welcome"
git mv "$welcome" "apps/desktop/src/Tela ação.tsx"
commit_brand "rename file with debt"
expect 1 "visible brand: renamed Unicode path is still checked" check_brand
expect_output "visible brand: reports renamed path" "Tela ação.tsx"
printf '<h1>Open Mexerica</h1>\n' >"apps/desktop/src/Tela ação.tsx"
commit_brand "remove visible debt"
expect 1 "visible brand: cleaned up copy requires a baseline reduction" check_brand
expect_output "visible brand: reports stale entry" "Stale baseline"
printf '{"version":1,"entries":[]}\n' >"$brand_baseline"
commit_brand "remove stale exception"
expect 0 "visible brand: removal with matching reduction passes" check_brand

android_view="apps/android/app/src/enterprise/java/Welcome.kt"
mkdir -p "$(dirname "$android_view")"
printf 'Text("Open Nuphos")\n' >"$android_view"
commit_brand "Android-only leak"
expect 1 "visible brand: Android-only leak fails" check_brand
expect_output "visible brand: reports Android source set" "$android_view"
git rm -q "$android_view"
ios_view="apps/ios/NuphosWidgets/Welcome.swift"
mkdir -p "$(dirname "$ios_view")"
printf 'Text("Open Nuphos")\n' >"$ios_view"
commit_brand "iOS-only leak"
expect 1 "visible brand: iOS-only leak fails" check_brand
expect_output "visible brand: reports widget" "$ios_view"
git rm -q "$ios_view"
sed -i.bak '/addGeneratedSourceDirectory(task, MexericaBrandStrings::output)/d' apps/android/app/build.gradle.kts
rm apps/android/app/build.gradle.kts.bak
commit_brand "remove Android branding registration"
expect 1 "visible brand: removing a transformation fails without copy changes" check_brand
expect_output "visible brand: reports broken transformation" "VB005"
printf '{\n' >"$brand_baseline"
commit_brand "malformed policy"
expect 2 "visible brand: malformed head baseline fails closed" check_brand
git rm -q "$brand_baseline"
commit_brand "missing policy"
expect 2 "visible brand: missing head baseline fails closed" check_brand
expect 2 "visible brand: invalid revision fails closed" node "$brand" --repo "$work/repo" --diff "$base" no-such-revision

if [[ $failures -gt 0 ]]; then
  echo "$failures check(s) failed."
  exit 1
fi
echo "All checks passed."
