// Mexerica: the person's own OpenCode for opencode-move-installed.ts, as npm installs it.
import { execSync } from 'node:child_process'
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { realHome, windows } from './pi-installed-app.ts'

const shell = (command: string) => execSync(command, { stdio: 'pipe', encoding: 'utf8' })

/** Where npm keeps this person's programs, as a terminal of theirs would put them. */
export function openCodeHere(root: string, userData: string) {
  const home = realHome ? homedir() : join(root, 'home')
  const prefix = windows ? join(home, 'AppData', 'Roaming', 'npm') : join(home, '.local')
  const programs = windows ? prefix : join(prefix, 'bin')
  const modules = join(prefix, windows ? '' : 'lib', 'node_modules')
  /** The folder of each account that signed in here. */
  const users = () => {
    const folder = join(userData, 'local-runtime', 'users')

    return existsSync(folder) ? readdirSync(folder).map((name) => join(folder, name)) : []
  }
  const versionHere = () =>
    /\d[\d.]*/u.exec(
      shell(`"${join(programs, windows ? 'opencode.cmd' : 'opencode')}" --version`),
    )?.[0]

  /** OpenCode `version` as this person's only one, with no conversation of another round. */
  function installOld(version: string) {
    const kept = join(root, `npm-${version}`)

    if (!existsSync(kept))
      shell(`npm install -g --no-audit --no-fund --prefix "${kept}" opencode-ai@${version}`)
    for (const name of ['opencode-ai', '@opencode'])
      rmSync(join(modules, name), { recursive: true, force: true, maxRetries: 5 })
    for (const name of ['opencode', 'opencode2'])
      for (const ending of ['', '.cmd', '.ps1'])
        rmSync(join(programs, name + ending), { force: true })
    // OpenCode's conversations: the account's own and the ones of the app's Agents.
    const places = [
      home,
      ...users().flatMap((user) => readdirSync(user).map((name) => join(user, name))),
    ]

    for (const place of places)
      for (const folder of ['.local/share/opencode', '.local/state/opencode', '.mexerica'])
        rmSync(join(place, folder), { recursive: true, force: true, maxRetries: 5 })
    cpSync(kept, prefix, { recursive: true, verbatimSymlinks: true })
    must(
      versionHere() === version,
      `OpenCode ${version} to be installed, got ${String(versionHere())}`,
    )
  }

  return {
    home,
    npmrc: join(home, '.npmrc'),
    modules,
    prefix,
    programs,
    users,
    versionHere,
    installOld,
  }
}
