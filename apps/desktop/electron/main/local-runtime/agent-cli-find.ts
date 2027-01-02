// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { extraAgentCliDirs } from '../mexerica/agent-cli-dirs.ts'
import { requireExternal } from '../mexerica/engine/external.ts'
import { runsOnItsOwn, windowsManagedDirs } from '../mexerica/windows-managed-cli.ts'

import {
  claudeDesktopClis,
  envValue,
  executable,
  homeOf,
  windowsStoreClis,
} from './agent-cli-apps.ts'

import type { LocalAgentProvider } from './agent-cli.ts'

/** Where `bun install -g` links a package's bin: `$BUN_INSTALL/bin`, by default `~/.bun/bin`.
 *  Bun's installer adds it to PATH only in the shell rc file it picks (e.g. ~/.bashrc, which a
 *  macOS login shell skips), so an app or service may not see it. */
function bunBinDirs(home: string, env: NodeJS.ProcessEnv): string[] {
  const own = path.join(home, '.bun', 'bin')
  const install = envValue(env, 'BUN_INSTALL')?.trim()
  const custom = install && path.join(install, 'bin')

  return custom && custom !== own ? [custom, own] : [own]
}

function fallbackDirs(home: string, env: NodeJS.ProcessEnv): string[] {
  if (process.platform === 'win32') {
    const appData = envValue(env, 'APPDATA') ?? path.join(home, 'AppData', 'Roaming')
    const localAppData = envValue(env, 'LOCALAPPDATA') ?? path.join(home, 'AppData', 'Local')

    return [
      path.join(home, '.local', 'bin'),
      // Grok Build's own installer (x.ai/cli/install.ps1), which leaves PATH alone.
      path.join(home, '.grok', 'bin'),
      // Antigravity's own installer (antigravity.google/cli/install.ps1), which leaves PATH alone.
      path.join(localAppData, 'agy', 'bin'),
      path.join(appData, 'npm'),
      ...bunBinDirs(home, env),
      path.join(localAppData, 'Microsoft', 'WinGet', 'Links'),
      // Command aliases of Microsoft Store apps.
      path.join(localAppData, 'Microsoft', 'WindowsApps'),
    ]
  }

  return [
    path.join(home, '.local', 'bin'),
    path.join(home, '.claude', 'local'),
    // Grok Build's own installer (x.ai/cli/install.sh), which leaves PATH alone.
    path.join(home, '.grok', 'bin'),
    // OpenCode's own installer (opencode.ai/install), which only adds it to PATH in some shells.
    path.join(home, '.opencode', 'bin'),
    ...bunBinDirs(home, env),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]
}

/** The CLI a macOS desktop app ships inside itself. */
const MAC_APP_CLI: Partial<Record<LocalAgentProvider, string>> = {
  codex: path.join('ChatGPT.app', 'Contents', 'Resources', 'codex-cli', 'bin', 'codex'),
  opencode: path.join('OpenCode.app', 'Contents', 'Resources', 'opencode-cli'),
}

/** The CLI a desktop app ships, for users without a separate install: the ChatGPT app carries
 *  Codex, and the OpenCode app carries OpenCode as `opencode-cli`, never on PATH. */
function appClis(provider: LocalAgentProvider, home: string, env: NodeJS.ProcessEnv): string[] {
  if (process.platform === 'darwin') {
    const inside = MAC_APP_CLI[provider]

    return inside
      ? ['/Applications', path.join(home, 'Applications')].map((dir) => path.join(dir, inside))
      : []
  }
  if (provider !== 'opencode') return []
  if (process.platform === 'win32') {
    const localAppData = envValue(env, 'LOCALAPPDATA') ?? path.join(home, 'AppData', 'Local')

    return [path.join(localAppData, 'Programs', 'OpenCode', 'resources', 'opencode-cli.exe')]
  }

  return ['/opt/OpenCode/resources/opencode-cli']
}

/** The file under `node_modules` that a Windows `.cmd` shim runs, else the file itself.
 *  npm's shim has it directly below, pnpm's a few folders down, in its global store. Yarn's global
 *  bin only calls a second shim in `node_modules\.bin`, which runs `..\<package>`; only that one
 *  hop is followed. */
function shimRuns(file: string, entry: RegExp, follow = true): string {
  if (path.extname(file).toLowerCase() !== '.cmd') return file
  let shim: string

  try {
    shim = readFileSync(file, 'utf8')
  } catch {
    return file
  }
  const forwarded = /^@"%~dp0\\([^"%]+\.cmd)"\s+%\*\s*$/iu.exec(shim)?.[1]
  const relative = forwarded ?? entry.exec(shim)?.[1]
  const target = relative && path.join(path.dirname(file), ...relative.split('\\'))

  if (!target || !executable(target)) return file
  if (!forwarded) return target
  const runs = follow ? shimRuns(target, entry, false) : target

  return runs === target ? file : runs
}

/**
 * npm and pnpm install a CLI on Windows as a `.cmd` shim, and for a package whose bin is an
 * executable (Claude Code's `claude.exe`, OpenCode's `opencode.exe`) the shim just runs it.
 * Agents spawn their CLI without a shell, and Node refuses to spawn a .cmd that way (EINVAL), so
 * they get the executable the shim runs.
 */
export function npmShimTarget(file: string): string {
  // A shim around a Node script names `%dp0%\node.exe` too, which is not the CLI.
  return shimRuns(file, /"%~?dp0%?\\((?:(?:[^"%:]+\\)?node_modules|\.\.)\\[^"]+\.exe)"/iu)
}

/**
 * Claude Code up to 2.1.112 installs as a Node script, which its adapter starts with `node` when
 * given the script itself. Only the adapter gets it: Windows cannot run a script file to probe it.
 */
export function claudeCodeScript(file: string): string {
  return shimRuns(
    file,
    /"%~?dp0%?\\((?:(?:[^"%:]+\\)?node_modules|\.\.)\\@anthropic-ai\\claude-code\\cli\.js)"/iu,
  )
}

/**
/** The last CLI found inside a Microsoft Store app, which only an async lookup can find, or picked by hand. */
export const storeCli: Partial<Record<LocalAgentProvider, string>> = {}

/** Mexerica: the CLIs this app carries, for a computer with no other (bundled-pi.ts). */
export const bundledCli: Partial<Record<LocalAgentProvider, string>> = {}
/** Mexerica: those of them that run before any the computer has. */
export const bundledFirst: Partial<Record<LocalAgentProvider, boolean>> = {}

/** The command each agent installs as, when it is not the provider's own id. */
const CLI_NAME: Partial<Record<LocalAgentProvider, string>> = {
  'claude-code': 'claude',
  antigravity: 'agy',
  cursor: 'cursor-agent',
  minimax: 'mcode',
}

/** The command's files in each folder, in the order they are tried. */
function cliFiles(provider: LocalAgentProvider, dirs: string[]): string[] {
  const command = CLI_NAME[provider] ?? provider
  const names = process.platform === 'win32' ? [`${command}.exe`, `${command}.cmd`] : [command]

  return dirs
    .filter(
      (dir) =>
        process.platform !== 'win32' ||
        provider !== 'claude-code' ||
        path.basename(dir).toLowerCase() !== 'windowsapps',
    )
    .flatMap((dir) => names.map((name) => path.join(dir, name)))
}

function firstCli(
  provider: LocalAgentProvider,
  files: string[],
  usable: (file: string, target: string) => boolean = () => true,
): string | null {
  for (const file of files)
    if (executable(file)) {
      requireExternal(provider, file)
      const target = npmShimTarget(file)

      if (!usable(file, target)) continue
      if (target !== file) requireExternal(provider, target)

      return target
    }

  return null
}

/** Mexerica: the CLI a Windows version manager keeps, looked for after every other place. */
function managedCli(provider: LocalAgentProvider, env: NodeJS.ProcessEnv): string | null {
  if (process.platform !== 'win32') return null

  try {
    return firstCli(provider, cliFiles(provider, windowsManagedDirs(env)), runsOnItsOwn)
  } catch {
    // A copy that cannot be verified counts as not found, as before these folders were searched.
    return null
  }
}

/** The CLI a terminal would run, falling back to the installers' default locations, then to
 *  the copy a desktop app (Claude, ChatGPT) keeps for itself, and last to a version manager's. */
export function findAgentCli(provider: LocalAgentProvider, env: NodeJS.ProcessEnv): string | null {
  requireExternal(provider)
  const carried = bundledCli[provider]
  const included = carried && executable(carried) ? carried : null

  if (included && bundledFirst[provider]) return included

  return installedCli(provider, env) ?? managedCli(provider, env) ?? included
}

/** Every place but the version managers'. */
function installedCli(provider: LocalAgentProvider, env: NodeJS.ProcessEnv): string | null {
  const home = homeOf(env)
  const dirs = [
    ...(envValue(env, 'PATH') ?? '').split(path.delimiter).filter(Boolean),
    ...fallbackDirs(home, env),
    ...extraAgentCliDirs(home, env),
  ]
  const found = firstCli(provider, [...cliFiles(provider, dirs), ...appClis(provider, home, env)])

  if (found) return found
  if (provider === 'claude-code') {
    const [desktop] = claudeDesktopClis(env)

    if (desktop) return desktop
  }
  const stored = storeCli[provider]

  if (!stored || !executable(stored)) return null
  requireExternal(provider, stored)

  return stored
}

/** findAgentCli, after also looking inside the Microsoft Store apps on Windows. */
export async function locateAgentCli(
  provider: LocalAgentProvider,
  env: NodeJS.ProcessEnv,
): Promise<string | null> {
  if (process.platform !== 'win32') return findAgentCli(provider, env)
  requireExternal(provider)
  // A Store app's copy comes before a version manager's, as it did before those were searched.
  if (!bundledCli[provider] && !installedCli(provider, env)) {
    const [store] = await windowsStoreClis(provider)

    if (store) {
      requireExternal(provider, store)
      storeCli[provider] = store
    }
  }

  return findAgentCli(provider, env)
}
