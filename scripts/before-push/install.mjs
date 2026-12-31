// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** The folders these steps run in that never had their packages installed. */
export function notInstalled(steps, root) {
  if (steps.length === 0) return []

  return [...new Set(['.', ...steps.map(({ cwd = '.' }) => cwd)])].filter(
    (folder) => !existsSync(path.join(root, folder, 'node_modules')),
  )
}

/** A new worktree has no packages; from bun's cache they take about a second. Failing is fine: the steps say it. */
export function install(folders, root) {
  const home = os.homedir()
  const PATH = [process.env.PATH, `${home}/.local/bin`, `${home}/.bun/bin`].join(path.delimiter)

  for (const folder of folders)
    spawnSync('bun', ['install', '--frozen-lockfile', '--ignore-scripts'], {
      cwd: path.join(root, folder),
      env: { ...process.env, PATH },
      stdio: 'ignore',
      timeout: 2 * 60_000,
    })
}
