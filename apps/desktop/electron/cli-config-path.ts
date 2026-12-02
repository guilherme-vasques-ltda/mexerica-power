// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import path from 'node:path'

import { configRoot } from '../../../brand/local-paths.ts'
import { mexericaPath } from '../../../brand/protected-paths.ts'

/** `bun run dev` points this at a dev-only file, so signing in to a local backend never replaces the installed app's session. */
export const CLI_CONFIG_PATH = path.resolve(
  process.env.NUPHOS_CLI_CONFIG || path.join(configRoot(), 'cli.yaml'),
)

/** A file beside the CLI's sign-in: `cli.yaml` → `desktop.yaml`, `cli.dev.yaml` → `desktop.dev.yaml` (as `apps/cli/src/config.rs`). */
export function siblingConfig(cliPath: string, name: string): string {
  const base = path.basename(cliPath)
  const file = base.startsWith('cli')
    ? `${name}${base.slice(3)}`
    : `${base.replace(/\.ya?ml$/, '')}.${name}.yaml`

  return path.join(path.dirname(cliPath), file)
}

/**
 * This app's own sign-in. The CLI keeps its own in cli.yaml, so each reads
 * only the keychain item it created and macOS never asks; `nuphos login`
 * starts from this one.
 */
export const DESKTOP_CONFIG_PATH = siblingConfig(CLI_CONFIG_PATH, 'desktop')
export const SAVED_API_PATH = `${CLI_CONFIG_PATH.replace(/\.ya?ml$/, '')}.api-url`

export function checkedConfigPath(at: string): string {
  return mexericaPath(at, 'NUPHOS_CLI_CONFIG')
}

for (const file of [CLI_CONFIG_PATH, DESKTOP_CONFIG_PATH, SAVED_API_PATH]) checkedConfigPath(file)
