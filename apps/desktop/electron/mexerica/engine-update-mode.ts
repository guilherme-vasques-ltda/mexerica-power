import { realpathSync } from 'node:fs'
import path from 'node:path'

import { appManagedCli, homeOf } from '../main/local-runtime/agent-cli-apps.ts'
import { bundledCli } from '../main/local-runtime/agent-cli-find.ts'
import { installsFromNpm } from '../main/local-runtime/agent-cli-install.ts'
import { SELF_UPDATE_ARGS } from '../main/local-runtime/agent-cli-update.ts'

import type { EngineMode } from './engine-updates.ts'
import type { LocalAgentProvider } from '../main/local-runtime/providers.ts'

/** Claude Code from a Homebrew cask does not update itself: its `update` only says to run `brew`. */
export function homebrewKeeps(
  provider: LocalAgentProvider,
  file: string,
  resolve: (file: string) => string = realpathSync,
): boolean {
  if (provider !== 'claude-code') return false
  try {
    return resolve(file).startsWith('/opt/homebrew/Caskroom/')
  } catch {
    return false
  }
}

/**
 * How the app keeps an engine current, from how it got onto this computer. Its own command knows its
 * install (Homebrew, npm, the vendor script), so that is run whenever it has one. A npm engine without
 * one is reinstalled only where the app put it, in ~/.local/bin. A desktop app's copy, an engine under
 * another package manager and the ones with no command are left to whoever installed them.
 */
export function engineMode(
  provider: LocalAgentProvider,
  file: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
  resolve?: (file: string) => string,
): EngineMode {
  if (file === bundledCli[provider] || appManagedCli(file, env)) return 'manual'
  if (homebrewKeeps(provider, file, resolve)) return 'manual'
  if (SELF_UPDATE_ARGS[provider]) return 'self'
  const ownNpmCopy =
    platform !== 'win32' && path.dirname(file) === path.join(homeOf(env), '.local', 'bin')

  return installsFromNpm(provider) && ownNpmCopy ? 'reinstall' : 'manual'
}
