// Mexerica (MEP-1207): isolated exec gate runner.
// - Never uses a shell (`shell: false`).
// - Enforces operator command allowlist + defense-in-depth shell denylist.
// - Minimal allowlisted env (never forwards backend secrets).
// - Process-group isolation (`detached: true` on POSIX) + SIGTERM/SIGKILL tree kill.
// - Hard settlement on `exit` + timeout + stream destruction so grandchildren cannot hang slots.
// - Combined stdout/stderr cap of 16 KB.
// - In-process concurrency semaphore, fail-closed on saturation.
import { spawn } from 'node:child_process'

import { buildGateChildEnv } from '@/config/mexerica-scheduled-gate'

import { releaseGateSlot, tryAcquireGateSlot } from './concurrency'
import { isCommandInAllowlist } from './guards'
import { GATE_KILL_GRACE_MS, MAX_GATE_OUTPUT_BYTES } from './types'
import { clampGateTimeoutMs, isForbiddenShellCommand } from './validate'

import type { ExecGate, GateEvaluationResult } from './types'
import type { ChildProcess } from 'node:child_process'

const EXIT_CLOSE_GRACE_MS = 100
const HARD_TIMEOUT_SETTLE_GRACE_MS = 250

export type RunExecGateOptions = {
  maxConcurrent: number
  allowlist: readonly string[]
  childEnv?: Record<string, string>
}

export async function runExecGate(
  gate: ExecGate,
  options: RunExecGateOptions,
): Promise<GateEvaluationResult> {
  const startedAt = Date.now()

  if (
    !gate.command ||
    gate.command.includes('\0') ||
    gate.command.includes('\n') ||
    gate.command.includes('\r') ||
    isForbiddenShellCommand(gate.command)
  ) {
    return errorSkip('invalid_command', startedAt)
  }
  if (!isCommandInAllowlist(gate.command, options.allowlist)) {
    return errorSkip('command_not_allowlisted', startedAt)
  }
  if (!tryAcquireGateSlot(options.maxConcurrent)) {
    return errorSkip('concurrency_limit', startedAt)
  }

  const timeoutMs = clampGateTimeoutMs(gate.timeoutMs)
  const env = options.childEnv ? { ...options.childEnv } : buildGateChildEnv()

  try {
    return await spawnIsolated(gate, env, timeoutMs, startedAt)
  } finally {
    releaseGateSlot()
  }
}

function errorSkip(reason: string, startedAt: number): GateEvaluationResult {
  return {
    decision: 'skip',
    kind: 'exec',
    reason,
    errored: true,
    durationMs: Date.now() - startedAt,
  }
}

function killProcessTree(child: ChildProcess, signal: NodeJS.Signals, detached: boolean): void {
  if (detached && typeof child.pid === 'number' && child.pid > 0) {
    try {
      process.kill(-child.pid, signal)

      return
    } catch {
      // Process group may have already exited; fall back to direct child kill.
    }
  }
  try {
    child.kill(signal)
  } catch {
    // Process already exited.
  }
}

function destroyStreams(child: ChildProcess): void {
  child.stdout?.destroy()
  child.stderr?.destroy()
}

function spawnIsolated(
  gate: ExecGate,
  env: Record<string, string>,
  timeoutMs: number,
  startedAt: number,
): Promise<GateEvaluationResult> {
  return new Promise((resolve) => {
    const detached = process.platform !== 'win32'
    let settled = false
    let timedOut = false
    let outputBytes = 0
    let truncated = false
    let killTimer: ReturnType<typeof setTimeout> | undefined
    let hardSettleTimer: ReturnType<typeof setTimeout> | undefined
    let exitDrainTimer: ReturnType<typeof setTimeout> | undefined

    const finish = (result: GateEvaluationResult) => {
      if (settled) return
      settled = true
      clearTimeout(timeoutTimer)
      if (killTimer) clearTimeout(killTimer)
      if (hardSettleTimer) clearTimeout(hardSettleTimer)
      if (exitDrainTimer) clearTimeout(exitDrainTimer)
      resolve(result)
    }

    const child = (() => {
      try {
        return spawn(gate.command, gate.args ?? [], {
          shell: false,
          detached,
          env,
          ...(gate.cwd ? { cwd: gate.cwd } : {}),
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch {
        return null
      }
    })()

    if (!child) {
      finish(errorSkip('spawn_error', startedAt))

      return
    }

    const settleOutcome = (code: number | null, signal: NodeJS.Signals | null) => {
      const durationMs = Date.now() - startedAt

      if (timedOut) {
        finish({
          decision: 'skip',
          kind: 'exec',
          reason: 'timeout',
          errored: true,
          durationMs,
          exitCode: code,
          outputBytes,
          truncated,
        })

        return
      }
      if (code === 0) {
        finish({
          decision: 'pass',
          kind: 'exec',
          reason: 'exit_zero',
          durationMs,
          exitCode: 0,
          outputBytes,
          truncated,
        })

        return
      }
      finish({
        decision: 'skip',
        kind: 'exec',
        reason: signal ? `signal_${signal}` : 'non_zero_exit',
        ...(signal ? { errored: true } : {}),
        durationMs,
        exitCode: code,
        outputBytes,
        truncated,
      })
    }

    const timeoutTimer = setTimeout(() => {
      timedOut = true
      killProcessTree(child, 'SIGTERM', detached)
      destroyStreams(child)
      killTimer = setTimeout(() => {
        killProcessTree(child, 'SIGKILL', detached)
      }, GATE_KILL_GRACE_MS)
      killTimer.unref?.()
      // Guarantee settlement even if a grandchild holds stdio open or `close` never fires.
      hardSettleTimer = setTimeout(() => {
        killProcessTree(child, 'SIGKILL', detached)
        destroyStreams(child)
        settleOutcome(null, 'SIGKILL')
      }, GATE_KILL_GRACE_MS + HARD_TIMEOUT_SETTLE_GRACE_MS)
      hardSettleTimer.unref?.()
    }, timeoutMs)

    const onChunk = (chunk: Buffer) => {
      if (outputBytes >= MAX_GATE_OUTPUT_BYTES) {
        truncated = true

        return
      }
      const next = outputBytes + chunk.length

      if (next > MAX_GATE_OUTPUT_BYTES) {
        outputBytes = MAX_GATE_OUTPUT_BYTES
        truncated = true
      } else {
        outputBytes = next
      }
    }

    child.stdout?.on('data', onChunk)
    child.stderr?.on('data', onChunk)

    child.once('error', () => {
      destroyStreams(child)
      finish({
        decision: 'skip',
        kind: 'exec',
        reason: 'spawn_error',
        errored: true,
        durationMs: Date.now() - startedAt,
        outputBytes,
        truncated,
      })
    })

    // If the direct child exits while a grandchild keeps stdout/stderr open, settle after brief drain.
    child.once('exit', (code, signal) => {
      if (settled) return
      exitDrainTimer = setTimeout(() => {
        if (settled) return
        killProcessTree(child, 'SIGKILL', detached)
        destroyStreams(child)
        settleOutcome(code, signal)
      }, EXIT_CLOSE_GRACE_MS)
      exitDrainTimer.unref?.()
    })

    child.once('close', (code, signal) => {
      settleOutcome(code, signal)
    })
  })
}
