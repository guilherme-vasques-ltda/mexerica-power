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
import { classifyEngineUpdateError } from './engine-update-error.ts'
import { EngineUpdates } from './engine-updates.ts'
import { openCodeInstall } from './opencode-move-files.ts'
import { OpenCodeMove } from './opencode-move.ts'

import type { LocalAgentProvider } from '../main/local-runtime/providers.ts'
import type { EnginePersisted, InstalledEngine } from './engine-updates.ts'

const TICK_MS = 2 * 60_000
/** How often a move to OpenCode 2 looks whether the reply in progress ended. */
const IDLE_LOOK_MS = 3000
/** After launch, so a start is not slowed by it. */
const LAUNCH_DELAY_MS = 30_000

type EngineUpdatesState = ReturnType<EngineUpdates['state']>
type OpenCodeMoveResult =
  { ok: true } | { ok: false; errorKind: ReturnType<typeof classifyEngineUpdateError> }
type UserEnv = (fresh?: boolean) => Promise<NodeJS.ProcessEnv>

let envOf: UserEnv = (_fresh) => Promise.resolve(process.env)
/** Looks at the agent again, as a program missing for a moment may have stopped it. */
let recheck: ((provider: LocalAgentProvider, restart?: boolean) => Promise<unknown>) | undefined
/** A look the person asked for reads the shell again, for a program installed since the app opened. */
let freshLook = false
let engineUpdates: EngineUpdates | undefined
let timer: NodeJS.Timeout | undefined

const storeFile = () => path.join(app.getPath('userData'), 'engine-updates.json')

/** The OpenCode found last is one the app can replace (opencode-move-files.ts). */
let movable = false

function offersOpenCode2(): boolean {
  const engine = updates()
    .state()
    .engines.find(({ provider }) => provider === 'opencode')

  return Boolean(movable && engine?.version?.startsWith('1.'))
}

/** A reply runs here, or a message is on its way to one. */
const working = async () => (await engineBusy(taskActivity)) || engineHold.busy()

function state(): EngineUpdatesState {
  const step = openCodeMove.state() ?? (offersOpenCode2() ? 'offered' : undefined)

  return { ...updates().state(), ...(step ? { openCodeMove: step } : {}) }
}

function tell(): void {
  const now = state()

  for (const win of BrowserWindow.getAllWindows())
    win.webContents.send('mexerica:engineUpdates:state', now)
}

const openCodeMove = new OpenCodeMove({
  note: () => path.join(app.getPath('userData'), 'opencode-2.json'),
  env: () => envOf(true),
  locate: async () => probeProgram('opencode', await envOf()),
  version: async () => probeVersion('opencode', await envOf()),
  idle: async () => {
    while (updates().state().checking || (await working()))
      await new Promise((resolve) => setTimeout(resolve, IDLE_LOOK_MS))
  },
  hold: async (work) => {
    let free = false

    await engineHold.update('opencode', async () => {
      free = !(await working())
      if (free) await work()
    })

    return free
  },
  restart: async () => recheck?.('opencode', true),
  changed: () => tell(),
})

async function moveOpenCode(): Promise<OpenCodeMoveResult> {
  try {
    await openCodeMove.start()

    return { ok: true }
  } catch (error) {
    console.warn(`Could not move to OpenCode 2: ${error instanceof Error ? error.message : ''}`)

    return { ok: false, errorKind: classifyEngineUpdateError(error) }
  } finally {
    await updates()
      .scan()
      .catch(() => {})
  }
}

function updates(): EngineUpdates {
  engineUpdates ??= new EngineUpdates({
    now: Date.now,
    installed: async () => {
      const env = await envOf(freshLook)

      freshLook = false
      const found = await Promise.all(
        LOCAL_AGENT_PROVIDERS.filter((provider) => provider !== 'custom').map(async (provider) => {
          const file = await probeProgram(provider, env)

          if (provider === 'opencode') movable = Boolean(file && openCodeInstall(file, env))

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
    busy: async () => openCodeMove.state() !== undefined || (await working()),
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
    changed: tell,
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
  // Before anything starts OpenCode: a move the app closed on is undone or finished.
  void engineHold
    .update('opencode', async () => {
      if (await openCodeMove.recover()) await recheck?.('opencode')
    })
    .catch((error: unknown) => console.warn(String(error)))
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
  'mexerica:engineUpdates': () => state(),
  'mexerica:openCodeMove': () => moveOpenCode(),
  'mexerica:engineUpdatesEnable': (_e: unknown, enabled: unknown) => {
    updates().setEnabled(enabled === true)

    return state()
  },
  'mexerica:engineUpdatesScan': async () => {
    freshLook = true
    await updates().scan()

    return state()
  },
  'mexerica:engineUpdatesRetry': (_e: unknown, provider?: unknown) => {
    if (provider !== undefined && !known(provider)) return state()
    updates().retry(known(provider))
    void tick()

    return state()
  },
}
