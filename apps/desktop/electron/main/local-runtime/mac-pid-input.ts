/* eslint-disable max-lines -- the file was near the limit; the browser switch (MEP-1241) adds its lines */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'

import {
  isMacInputTool,
  isRecord,
  validMacArgs,
} from '../../../src/mexerica/chrome-agent/arguments.ts'
import { availableRuntimeProgram } from '../../mexerica/cli-host-paths.ts'
import {
  blockedBrowser,
  browsersAllowedHere,
  sentAllowedApps,
  evaluateCuaCall,
  cuaModeOf,
} from '../../mexerica/cua-policy.ts'
import { appNameFromPath } from '../../mexerica/cua-sensitive-apps.ts'
import { isOwnDesktop } from '../../mexerica/own-desktop.ts'
import { failed } from './cua-host.ts'
import type { CuaCall, CuaToolResult } from './cua-host.ts'
import type { MacInputArgs } from '../../../src/mexerica/chrome-agent/arguments.ts'

const OUTPUT_MAX = 8192
const DEADLINE_MS = 6000
const MAX_INPUT_MS = 30_000
const errors: ReadonlySet<string> = new Set([
  'INVALID_PID',
  'PROCESS_NOT_FOUND',
  'PROCESS_CHANGED',
  'WINDOW_NOT_FOUND',
  'WINDOW_PID_MISMATCH',
  'ACCESSIBILITY_REQUIRED',
  'SENSITIVE_TARGET',
  'FOCUS_REQUIRED',
  'USER_INTERRUPTED',
  'UNSUPPORTED_KEY',
  'TIMEOUT',
  'CANCELLED',
  'DELIVERY_UNVERIFIED',
])

type Identity = { pid: number; bundleId: string; launchTime: number; name?: string; path?: string }
type Reply = Record<string, unknown>
type Helper = (
  binary: string,
  request: Reply & { deadline: number },
  signal: AbortSignal,
) => Promise<Reply>

export function macPidBinary(root: string, platform = process.platform): string | undefined {
  return platform === 'darwin' ? availableRuntimeProgram(root, 'mac-screen-host') : undefined
}

const helper: Helper = async (binary, request, signal) => {
  if (signal.aborted) return { ok: false, code: 'CANCELLED' }

  return new Promise((resolve) => {
    const child = spawn(binary, ['--pid-input'], {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { PATH: '/usr/bin:/bin' },
    })
    let output = ''
    let forced: ReturnType<typeof setTimeout> | undefined
    const cancel = () => {
      child.stdin.end('\n')
      forced ??= setTimeout(() => child.kill('SIGKILL'), 1500)
    }
    const timer = setTimeout(cancel, Math.max(0, request.deadline - Date.now()))
    const finish = (result: Reply) => {
      clearTimeout(timer)
      clearTimeout(forced)
      signal.removeEventListener('abort', cancel)
      resolve(result)
    }

    child.stdin.on('error', () => {})
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk
      if (output.length > OUTPUT_MAX) cancel()
    })
    child.once('error', () => finish({ ok: false, code: 'UNAVAILABLE' }))
    child.once('close', (code) => {
      if (signal.aborted) return finish({ ok: false, code: 'CANCELLED' })
      if (code !== 0 || output.length > OUTPUT_MAX)
        return finish({ ok: false, code: 'DELIVERY_UNVERIFIED' })
      try {
        const response: unknown = JSON.parse(output)

        return finish(
          isRecord(response) && response.version === 1 && response.id === request.id
            ? response
            : { ok: false, code: 'DELIVERY_UNVERIFIED' },
        )
      } catch {
        finish({ ok: false, code: 'DELIVERY_UNVERIFIED' })
      }
    })
    signal.addEventListener('abort', cancel, { once: true })
    child.stdin.write(`${JSON.stringify(request)}\n`)
  })
}

function targetOf(reply: Reply): Identity | undefined {
  const identity = reply.target

  if (
    reply.ok !== true ||
    !isRecord(identity) ||
    typeof identity.pid !== 'number' ||
    !Number.isInteger(identity.pid) ||
    identity.pid <= 0 ||
    typeof identity.bundleId !== 'string' ||
    !identity.bundleId ||
    typeof identity.launchTime !== 'number' ||
    !Number.isFinite(identity.launchTime)
  )
    return undefined

  return {
    pid: identity.pid,
    bundleId: identity.bundleId,
    launchTime: identity.launchTime,
    name: typeof identity.name === 'string' ? identity.name : undefined,
    path: typeof identity.path === 'string' ? identity.path : undefined,
  }
}

function failure(raw: Reply): CuaToolResult {
  const code = typeof raw.code === 'string' && errors.has(raw.code) ? raw.code : 'UNAVAILABLE'

  return failed(`macOS keyboard input: ${code}`)
}

export class MacPidInput {
  private busy = false
  private binary?: string
  private compatible = false

  private readonly locate: () => string | undefined
  private readonly canActivate: () => boolean
  private readonly runHelper: Helper

  constructor(
    locate: () => string | undefined,
    canActivate: () => boolean,
    runHelper: Helper = helper,
  ) {
    this.locate = locate
    this.canActivate = canActivate
    this.runHelper = runHelper
  }

  async refresh(): Promise<boolean> {
    const binary = this.locate()

    if (binary === this.binary) return this.compatible
    this.binary = binary
    this.compatible = false
    if (!binary) return false
    const result = await this.request(binary, { operation: 'version' }, AbortSignal.timeout(2000))

    if (this.binary === binary && result.ok === true) this.compatible = true

    return this.compatible
  }

  available(): boolean {
    return this.compatible && this.binary === this.locate()
  }

  async run(call: CuaCall, signal: AbortSignal, gate: () => boolean): Promise<CuaToolResult> {
    if (
      !isMacInputTool(call.tool) ||
      call.code !== undefined ||
      !validMacArgs(call.tool, call.arguments ?? {})
    )
      return failed('Invalid macOS keyboard arguments.')
    if (this.busy) return failed('macOS keyboard input is busy.')
    if (signal.aborted || !gate()) return failure({ code: 'CANCELLED' })
    this.busy = true
    try {
      if (!(await this.refresh()) || !this.binary)
        return failed('macOS keyboard input is unavailable on this device.')

      return await this.input(this.binary, call, call.arguments as MacInputArgs, signal, gate)
    } finally {
      this.busy = false
    }
  }

  private async input(
    binary: string,
    call: CuaCall,
    args: MacInputArgs,
    signal: AbortSignal,
    gate: () => boolean,
  ): Promise<CuaToolResult> {
    const lookup = await this.request(binary, { operation: 'identify', pid: args.pid }, signal)
    const target = targetOf(lookup)

    if (!target || (args.pid !== undefined && target.pid !== args.pid)) return failure(lookup)
    if (isOwnDesktop(target.pid, target.bundleId)) return failure({ code: 'SENSITIVE_TARGET' })
    const allowed = this.authorize(call, target)

    if (!allowed.allow) return failed(allowed.reason)
    if (!gate() || signal.aborted) return failure({ code: 'CANCELLED' })
    const background = args.background ?? args.pid !== undefined
    const activation = () => args.allowForegroundFallback === true && this.canActivate()
    const budget = Math.min(MAX_INPUT_MS, DEADLINE_MS + (args.text?.length ?? 0) * 8)
    const request = {
      operation: 'input',
      directed: true, // Legacy v1 helpers need this even for foreground input.
      pid: target.pid,
      expectedBundleId: target.bundleId,
      expectedLaunchTime: target.launchTime,
      windowId: args.window_id,
      restoreFocus: args.restoreFocus !== false,
      // Mexerica (MEP-1241): the helper refuses browsers unless the owner's switch lets them.
      allowBrowsers: browsersAllowedHere(),
      action:
        call.tool === 'mac_type_text'
          ? { kind: 'text', text: args.text }
          : { kind: 'shortcut', key: args.key, modifiers: args.modifiers ?? [] },
    }
    let result = await this.request(
      binary,
      {
        ...request,
        mode: background ? 'background' : 'foreground',
        allowActivation: !background && activation(),
      },
      signal,
      budget,
    )

    if (
      background &&
      result.code === 'FOCUS_REQUIRED' &&
      result.posted === false &&
      activation() &&
      gate() &&
      !signal.aborted &&
      this.authorize(call, target).allow
    ) {
      const fallback = { ...request, mode: 'foreground', allowActivation: true }

      result = await this.request(binary, fallback, signal, budget)
    }
    if (
      result.ok !== true ||
      (result.delivery !== 'posted_to_pid' && result.delivery !== 'foreground_posted')
    )
      return failure(result)

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            delivery: result.delivery,
            focusChanged: result.focusChanged === true,
            focusRestored: result.focusRestored === true,
          }),
        },
      ],
    }
  }

  private authorize(call: CuaCall, target: Identity) {
    if (
      [target.bundleId, target.name, appNameFromPath(target.path ?? '')].some(
        (value) => value && blockedBrowser({ bundleId: value, name: value }),
      )
    )
      return {
        allow: false as const,
        reason: 'macOS keyboard input requires a non-browser target.',
      }

    return evaluateCuaCall(call, {
      mode: cuaModeOf(call),
      allowedApps: sentAllowedApps(call.allowedApps),
      target,
    })
  }

  private request(
    binary: string,
    body: Reply,
    signal: AbortSignal,
    budget = DEADLINE_MS,
  ): Promise<Reply> {
    return this.runHelper(
      binary,
      {
        ...body,
        version: 1,
        id: randomUUID(),
        deadline: Date.now() + budget,
      },
      signal,
    )
  }
}
