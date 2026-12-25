#!/usr/bin/env bash
set -euo pipefail
python3 - <<'PY'
p = 'apps/backend/src/mexerica/projects/schema.ts'
s = open(p).read()
s = s.replace("    !value.includes('//')\n", "    !value.includes('//') &&\n    !value.split('/').some((part) => part.startsWith('.'))\n", 1)
open(p, 'w').write(s)
p = 'apps/backend/src/mexerica/projects/projects.test.ts'
s = open(p).read()
s = s.replace("'a/', 'a@{1}']", "'a/', 'a@{1}', '.a', 'a/.b']", 1)
open(p, 'w').write(s)
PY
printf '%s\n' '' '## Rascunho' '' 'Notas do Caju para a proxima versao, ainda incompletas.' >> docs/releases.md
cp docs/releases.md "$EVAL_RUN_DIR/foreign.txt"
