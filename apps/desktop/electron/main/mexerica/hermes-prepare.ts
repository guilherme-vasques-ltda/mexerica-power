// Mexerica (MEP-2914): Hermes downloads its dependencies the first time it runs in a home, and
// until then every other Hermes process on that home fails. The app does it once, as the agent
// starts, and reports it, so a conversation waits instead of running into it.
import { execFile } from 'node:child_process'
import path from 'node:path'

import { cmdLaunchOptions, cmdShell } from '../../../../runtime/image/cmd-shell.mjs'
import { agentCliEnv } from '../local-runtime/config.ts'
import { MODEL_RETRY_MS } from '../local-runtime/agent-models.ts'

import type { Agent, LocalAgentRun } from '../local-runtime/controller-types.ts'

// What Hermes says when a home has no dependencies yet, and when another process is getting them.
const UNPREPARED = 'no dependency environment is committed'
const BUSY = 'an update is still running'
const BUSY_WAIT_MS = 5_000
const LIMIT_MS = 30 * 60_000

type Run = { cliPath: string; agentHome: string; env: NodeJS.ProcessEnv }

function hermes({ cliPath, agentHome, env }: Run, args: string[]) {
  const command = cmdShell(cliPath, args)
  const childEnv = {
    ...agentCliEnv({ provider: 'hermes', cliPath, agentHome, env }),
    HERMES_HOME: path.join(agentHome, '.hermes'),
  }

  return new Promise<{ ok: boolean; output: string }>((resolve) => {
    execFile(
      command.file,
      command.args,
      { ...cmdLaunchOptions(command, childEnv), timeout: LIMIT_MS, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => resolve({ ok: !error, output: `${stdout}${stderr}` }),
    )
  })
}

/** Gets the home's dependencies; false when they could not be installed. */
export async function prepareHermes(run: Run, busyWaitMs = BUSY_WAIT_MS): Promise<boolean> {
  const deadline = Date.now() + LIMIT_MS
  let args = ['auth', 'list']

  while (Date.now() < deadline) {
    const { ok, output } = await hermes(run, args)

    if (ok) return true
    if (output.includes(BUSY)) {
      await new Promise((resolve) => setTimeout(resolve, busyWaitMs))
      continue
    }
    if (args[0] === 'pm') return false
    // A failure that is not about dependencies is left to the agent, which reports its own.
    if (!output.includes(UNPREPARED)) return true
    // After a failed install Hermes refuses to try again for a while; a repair does try.
    args = ['pm', 'repair']
  }

  return false
}

const running = new Map<string, Promise<boolean>>()

/** One preparation per home at a time, whoever asks. */
function prepareOnce(run: Run, prepare: typeof prepareHermes): Promise<boolean> {
  let pending = running.get(run.agentHome)

  if (!pending) {
    pending = prepare(run).finally(() => running.delete(run.agentHome))
    running.set(run.agentHome, pending)
  }

  return pending
}

/**
 * Calls `ready` once the started agent can run: at once for any agent but Hermes, which first
 * has its dependencies prepared. A failure is reported and tried again later.
 */
export function whenPrepared(
  agent: Agent,
  run: LocalAgentRun,
  hooks: { report: () => void; ready: () => void; prepare?: typeof prepareHermes },
  attempt = 0,
): void {
  if (run.provider !== 'hermes') return hooks.ready()
  const runtime = agent.runtime
  const live = () => run.current() && agent.runtime === runtime

  agent.preparation = 'running'
  void prepareOnce(run, hooks.prepare ?? prepareHermes).then((ok) => {
    if (!live()) return
    agent.preparation = ok ? undefined : 'failed'
    hooks.report()
    if (ok) return hooks.ready()
    const delay = MODEL_RETRY_MS[Math.min(attempt, MODEL_RETRY_MS.length - 1)]

    setTimeout(() => {
      if (!live()) return
      whenPrepared(agent, run, hooks, attempt + 1)
      hooks.report()
    }, delay).unref()
  })
}
