// Mexerica (MEP-1207): isolated exec gate runner.
// - Never uses a shell (`shell: false`).
// - Minimal allowlisted env (never forwards backend secrets).
// - Hard timeout with SIGTERM followed by SIGKILL grace.
// - Combined stdout/stderr cap of 16 KB.
// - In-process concurrency semaphore, fail-closed on saturation.
import { spawn } from 'node:child_process'

import { buildGateChildEnv } from '@/config/mexerica-scheduled-gate'

import { releaseGateSlot, tryAcquireGateSlot } from './concurrency'
import { GATE_KILL_GRACE_MS, MAX_GATE_OUTPUT_BYTES } from './types'
import { clampGateTimeoutMs, isForbiddenShellCommand } from './validate'

import type { ExecGate, GateEvaluationResult } from './types'

export type RunExecGateOptions = {
  maxConcurrent: number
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
    return {
      decision: 'skip',
      kind: 'exec',
      reason: 'invalid_command',
      durationMs: Date.now() - startedAt,
    }
  }
  if (!tryAcquireGateSlot(options.maxConcurrent)) {
    return {
      decision: 'skip',
      kind: 'exec',
      reason: 'concurrency_limit',
      durationMs: Date.now() - startedAt,
    }
  }

  const timeoutMs = clampGateTimeoutMs(gate.timeoutMs)
  const env = options.childEnv ? { ...options.childEnv } : buildGateChildEnv()

  try {
    return await spawnIsolated(gate, env, timeoutMs, startedAt)
  } finally {
    releaseGateSlot()
  }
}

function spawnIsolated(
  gate: ExecGate,
  env: Record<string, string>,
  timeoutMs: number,
  startedAt: number,
): Promise<GateEvaluationResult> {
  return new Promise((resolve) => {
    let settled = false
    let timedOut = false
    let outputBytes = 0
    let truncated = false
    let killTimer: ReturnType<typeof setTimeout> | undefined

    const finish = (result: GateEvaluationResult) => {
      if (settled) return
      settled = true
      clearTimeout(timeoutTimer)
      if (killTimer) clearTimeout(killTimer)
      resolve(result)
    }

    const child = (() => {
      try {
        return spawn(gate.command, gate.args ?? [], {
          shell: false,
          env,
          ...(gate.cwd ? { cwd: gate.cwd } : {}),
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch {
        return null
      }
    })()

    if (!child) {
      finish({
        decision: 'skip',
        kind: 'exec',
        reason: 'spawn_error',
        durationMs: Date.now() - startedAt,
      })

      return
    }

    const timeoutTimer = setTimeout(() => {
      timedOut = true
      try {
        child.kill('SIGTERM')
      } catch {
        // Process may have already exited.
      }
      killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          // Process already exited after SIGTERM.
        }
      }, GATE_KILL_GRACE_MS)
      killTimer.unref?.()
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
      finish({
        decision: 'skip',
        kind: 'exec',
        reason: 'spawn_error',
        durationMs: Date.now() - startedAt,
        outputBytes,
        truncated,
      })
    })

    child.once('close', (code, signal) => {
      const durationMs = Date.now() - startedAt

      if (timedOut) {
        finish({
          decision: 'skip',
          kind: 'exec',
          reason: 'timeout',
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
        durationMs,
        exitCode: code,
        outputBytes,
        truncated,
      })
    })
  })
}
