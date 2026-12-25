// Re-read .env on every (re)start: children spawn with `{...process.env, …}`
// and an inherited variable beats the .env the child loads itself, so edits
// would otherwise be silently ignored. Parsing is minimal, matching Bun's.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { parseEnvFile } from './dev-local-stack-env.ts'
import { BACKEND_DIR, ROOT } from './dev-workspace.ts'

// Keys the last freshEnv() sourced from a file. A key deleted from .env would
// otherwise keep reaching the child from the boot-time process.env copy, so a
// restart could not unset anything — only change it.
let lastFileEnvKeys = new Set<string>()

// process.env with previously file-sourced keys that have since disappeared
// removed, so `{...inheritedEnv(), ...freshEnv()}` reflects deletions too.
function inheritedEnv(current: Record<string, string>): NodeJS.ProcessEnv {
  const base: NodeJS.ProcessEnv = { ...process.env }

  for (const key of lastFileEnvKeys) {
    if (!(key in current)) delete base[key]
  }

  return base
}

function freshEnv(files: string[]): Record<string, string> {
  const out: Record<string, string> = {}

  for (const file of files) {
    let text: string

    try {
      text = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    Object.assign(out, parseEnvFile(text))
  }
  lastFileEnvKeys = new Set(Object.keys(out))

  return out
}

// Only the backend reads .env files: loading them for the desktop would hand
// MONGODB_URI, JWT/Stripe/cloud secrets to Electron and its dependency tree;
// everything the desktop needs is set explicitly at its spawn site.
export function backendEnv(): NodeJS.ProcessEnv {
  const file = freshEnv([
    join(ROOT, '.env'),
    join(ROOT, '.env.local'),
    join(BACKEND_DIR, '.env'),
    join(BACKEND_DIR, '.env.local'),
  ])

  return { ...inheritedEnv(file), ...file }
}
