// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { RESULT_LEASE_MS, STEP_RESULT_IPC } from '../../../../shared/mexerica/skyberga-result.ts'

import { frameOf } from './ipc.ts'
import { cloudRequest, matches } from './session-link.ts'

import type { TrustedFrame } from './ipc.ts'
import type { Binding } from './session-link.ts'
import type { ResultRequest } from './step-result.ts'
import type { SkybergaStepWork } from './step-work.ts'
import type { WebContents } from 'electron'

type Host = {
  active: () => Binding | null
  current: (grant: ResultRequest['grant']) => boolean
  controller: { signalFor: (grant: ResultRequest['grant']) => AbortSignal | null }
}
export type ShowResult = (
  request: ResultRequest,
  steps: Pick<SkybergaStepWork, 'result'>,
) => boolean

async function allowed(binding: Binding, messageId: string, signal: AbortSignal) {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(5000)])
  const reply = await cloudRequest(binding, true, undefined, timeout, messageId).catch(() => null)

  if (!reply || reply.status === 408 || reply.status >= 500) return 'offline' as const
  if (!reply.ok) return false
  const permission = (await reply.json().catch(() => null)) as { stepResult?: unknown } | null

  return timeout.aborted ? ('offline' as const) : permission?.stepResult === 1
}

const CHECK_PROGRESS_MS = 1500

export function resultDelivery(
  host: Host,
  trusted: (sender: WebContents) => TrustedFrame | undefined,
  source: () => WebContents | undefined,
  access = allowed,
) {
  let close: (() => void) | undefined

  const show: ShowResult = (request, steps) => {
    const { grant, messageId } = request
    const sender = source()
    const binding = host.active()
    const session = host.controller.signalFor(grant)
    const record = steps.result(request)

    if (!sender || sender.isDestroyed() || !binding || !session || record === null) return false
    const frame = sender.mainFrame
    const stop = new AbortController()
    const signal = AbortSignal.any([session, stop.signal, ...(record ? [record.signal] : [])])
    const place = () => {
      if (signal.aborted || source() !== sender || host.controller.signalFor(grant) !== session)
        return 'ended'
      const owner = frameOf(sender, frame, trusted(sender))

      if (!owner || owner.userId !== grant.userId || owner.deviceId !== grant.deviceId)
        return 'ended'
      if (owner.conversationId !== grant.conversationId) return 'away'

      return host.active() === binding && matches(grant, binding) && host.current(grant)
        ? 'here'
        : 'ended'
    }

    if (place() !== 'here') return false
    close?.()
    let timer: ReturnType<typeof setTimeout>
    let visible = false

    const hide = () => {
      if (visible && !sender.isDestroyed() && sender.mainFrame === frame) {
        visible = false
        try {
          frame.send(STEP_RESULT_IPC, null)
        } catch {
          return
        }
      }
    }
    const end = () => {
      if (close !== end) return
      close = undefined
      clearTimeout(timer)
      stop.abort()
      hide()
    }

    close = end
    signal.addEventListener('abort', end, { once: true })
    const wait = (ms: number) => {
      hide()
      timer = setTimeout(check, ms)
    }
    const refresh = async () => {
      const before = place()

      if (before === 'ended') return end()
      if (before === 'away') return wait(CHECK_PROGRESS_MS)
      const permission = await access(binding, messageId, signal)
      const after = place()

      if (after === 'ended' || permission === false) return end()
      if (after === 'away') return wait(CHECK_PROGRESS_MS)
      if (permission !== true) return wait(RESULT_LEASE_MS / 2)
      const latest = steps.result(request)

      if (latest === null) return end()
      const result = latest?.read() ?? { status: 'unknown', lines: [] }
      const { teamId, conversationId } = binding
      const validUntil = Date.now() + RESULT_LEASE_MS

      frame.send(STEP_RESULT_IPC, { teamId, conversationId, messageId, validUntil, ...result })
      visible = true
      timer = setTimeout(
        check,
        result.status === 'running' ? CHECK_PROGRESS_MS : RESULT_LEASE_MS / 2,
      )
    }
    const check = () => void refresh().catch(end)

    check()

    return true
  }

  return { show, dispose: () => close?.() }
}
