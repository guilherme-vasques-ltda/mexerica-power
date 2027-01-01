// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The engine updates (engine-updates.ts) as the app wires them: where they are kept, the timer, and
// the IPC channels the Updates screen uses.

import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { app, BrowserWindow } from 'electron'

import { isDev } from '../main/env.ts'
import { locateAgentCli } from '../main/local-runtime/agent-cli-find.ts'
import { LOCAL_AGENT_NAMES, LOCAL_AGENT_PROVIDERS } from '../main/local-runtime/providers.ts'
import { taskActivity } from '../main/local-runtime/sleep-prevention-electron.ts'

import { engineHold } from './engine-hold.ts'
import { engineMode } from './engine-update-mode.ts'
import { homebrewOnly, probeEnv, probeProgram, probeVersion } from './engine-probe.ts'
import { engineBusy, updateEngine } from './engine-update-run.ts'
import { EngineUpdates } from './engine-updates.ts'

import type { LocalAgentProvider } from '../main/local-runtime/providers.ts'
import type { EnginePersisted, InstalledEngine } from './engine-updates.ts'

const TICK_MS = 2 * 60_000
/** After launch, so a start is not slowed by it. */
const LAUNCH_DELAY_MS = 30_000

type UserEnv = (fresh?: boolean) => Promise<NodeJS.ProcessEnv>

let envOf: UserEnv = (_fresh) => Promise.resolve(process.env)
/** Looks at the agent again, as a program missing for a moment may have stopped it. */
let recheck: ((provider: LocalAgentProvider) => Promise<unknown>) | undefined
/** A look the person asked for reads the shell again, for a program installed since the app opened. */
let freshLook = false
let engineUpdates: EngineUpdates | undefined
let timer: NodeJS.Timeout | undefined

const storeFile = () => path.join(app.getPath('userData'), 'engine-updates.json')

function updates(): EngineUpdates {
  engineUpdates ??= new EngineUpdates({
    now: Date.now,
    installed: async () => {
      const env = await envOf(freshLook)

      freshLook = false
      const found = await Promise.all(
        LOCAL_AGENT_PROVIDERS.filter((provider) => provider !== 'custom').map(async (provider) => {
          const file = await probeProgram(provider, env)

          return file
            ? ({
                provider,
                name: LOCAL_AGENT_NAMES[provider],
                mode: engineMode(provider, file, probeEnv(env)),
              } satisfies InstalledEngine)
            : null
        }),
      )

      return found.filter((engine) => engine !== null)
    },
    homebrew: async () => {
      const env = await envOf()

      return LOCAL_AGENT_PROVIDERS.filter(
        (provider) => provider !== 'custom' && homebrewOnly(provider, env),
      ).map((provider) => LOCAL_AGENT_NAMES[provider])
    },
    // Looking never runs a program with the person's whole environment (engine-probe.ts).
    version: async (provider) => probeVersion(provider, await envOf()),
    update: (provider, mode) =>
      engineHold.update(provider, async () => {
        try {
          const env = await envOf()
          const file = await probeProgram(provider, env)

          if (!file || file !== (await locateAgentCli(provider, env)))
            throw new Error('The program in use is not the one that was checked.')
          await updateEngine(provider, mode, env, undefined, file)
        } finally {
          await recheck?.(provider).catch(() => {})
        }
      }),
    busy: async () => (await engineBusy(taskActivity)) || engineHold.busy(),
    load: () => {
      try {
        return JSON.parse(readFileSync(storeFile(), 'utf8')) as unknown
      } catch {
        return
      }
    },
    save: (value: EnginePersisted) => {
      try {
        writeFileSync(storeFile(), JSON.stringify(value), { mode: 0o600 })
      } catch {
        // The next round writes it again.
      }
    },
    changed: () => {
      const state = updates().state()

      for (const win of BrowserWindow.getAllWindows())
        win.webContents.send('mexerica:engineUpdates:state', state)
    },
    fail: (provider, error) =>
      console.warn(
        `Could not update ${provider}: ${error instanceof Error ? error.message : String(error)}`,
      ),
  })

  return engineUpdates
}

const tick = () =>
  updates()
    .tick()
    .catch((error: unknown) => console.warn(String(error)))

/** Checks now and every few hours; `env` is the user's shell environment, so the engines are found as in a terminal. */
export function startEngineUpdates(env: UserEnv, look?: typeof recheck): boolean {
  // Looking for the engines is only a read, so it works in every build.
  envOf = env
  recheck = look
  // Updating them is only the installed app's: a development window leaves the developer's engines alone.
  if (timer || isDev || !app.isPackaged) return false
  updates().start()
  setTimeout(() => void tick(), LAUNCH_DELAY_MS).unref()
  timer = setInterval(() => void tick(), TICK_MS)
  timer.unref()

  return true
}

export function stopEngineUpdates(): void {
  if (timer) clearInterval(timer)
  timer = undefined
}

const known = (value: unknown): LocalAgentProvider | undefined =>
  LOCAL_AGENT_PROVIDERS.find((provider) => provider === value)

export const engineUpdatesChannels = {
  'mexerica:engineUpdates': () => updates().state(),
  'mexerica:engineUpdatesEnable': (_e: unknown, enabled: unknown) =>
    updates().setEnabled(enabled === true),
  'mexerica:engineUpdatesScan': () => {
    freshLook = true

    return updates().scan()
  },
  'mexerica:engineUpdatesRetry': (_e: unknown, provider?: unknown) => {
    if (provider !== undefined && !known(provider)) return updates().state()
    updates().retry(known(provider))
    void tick()

    return updates().state()
  },
}
