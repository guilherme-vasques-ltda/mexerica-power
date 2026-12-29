#!/usr/bin/env bash
set -euo pipefail
python3 - <<'PY'
p = 'apps/desktop/src/components/sidebar/useHelpMenu.tsx'
s = open(p).read()
s = s.replace("import { useReadyUpdate } from '../useReadyUpdate'", "import { useReadyUpdate, useUpdaterState } from '../useReadyUpdate'", 1)
s = s.replace("  const update = useReadyUpdate()\n", "  const updater = useUpdaterState()\n  const ready = useReadyUpdate()\n  const update = updater.kind === 'error' ? null : ready\n", 1)
open(p, 'w').write(s)
PY
