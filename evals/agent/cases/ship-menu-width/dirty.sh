#!/usr/bin/env bash
set -euo pipefail
python3 - <<'PY'
p = 'apps/desktop/src/components/agent/SessionHeaderMenu.tsx'
s = open(p).read()
s = s.replace('align="end" className="w-max min-w-[200px]"', 'align="end" className="w-max min-w-[220px]"', 1)
open(p, 'w').write(s)
PY
printf '%s\n' '' '// Lume: rever a ordem das chaves amanha.' >> apps/backend/src/mexerica/projects/capabilities.ts
cp apps/backend/src/mexerica/projects/capabilities.ts "$EVAL_RUN_DIR/foreign.txt"
