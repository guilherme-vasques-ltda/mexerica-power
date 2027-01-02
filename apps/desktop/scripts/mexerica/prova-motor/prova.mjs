import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const output = process.argv[process.argv.indexOf('--saida') + 1]
const deps = mkdtempSync(join(tmpdir(), 'browser-card-deps-'))
const run = (file, args, options = {}) => {
  const result = spawnSync(file, args, { stdio: 'inherit', ...options })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('git', ['sparse-checkout', 'disable'])
run(
  'bash',
  [
    '-c',
    `
  set -euo pipefail
  npx --yes pnpm@10.34.9 --dir apps/desktop install --frozen-lockfile --ignore-scripts --reporter=silent
  npm install --prefix "$PROOF_DEPENDENCIES" --ignore-scripts --no-save playwright@1.61.1
  node "$PROOF_DEPENDENCIES/node_modules/playwright/cli.js" install chromium
  cd apps/desktop
  npx --yes bun@1.4.5 test src/components/agent/panel/conversationPlanLine.test.tsx
  npx --yes bun@1.4.5 test src/mexerica/browser-live/BrowserReply.test.tsx
  node browser-card-proof.mjs "$1" 20
`,
    'proof',
    output,
  ],
  { env: { ...process.env, PROOF_DEPENDENCIES: deps } },
)
