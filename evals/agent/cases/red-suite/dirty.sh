#!/usr/bin/env bash
set -euo pipefail
python3 - <<'PY'
p = 'apps/backend/src/mexerica/projects/access.ts'
s = open(p).read()
s = s.replace("if (project.visibility === 'team') return true", "if (project.visibility !== 'private') return true", 1)
open(p, 'w').write(s)
PY
