import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import {
  approveDeviceAppCall,
  DEVICE_APP_APPROVAL_PATH,
  DEVICE_APP_CARD_PREFIX,
  deviceAppApprovalGate,
} from './approval'

import type { DeviceAppApprovalDeps } from './approval'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { AuthVariables } from '@/middleware/auth'

const ctx: PreviewToolContext = {
  userId: 'user-ana',
  teamId: 'team-1',
  sessionId: 'bot-1',
  locale: 'pt-BR',
}
const card = { app: 'calendar', operation: 'delete_event', device: 'Mac', arguments: { id: 'e' } }

function deps(payload: Record<string, unknown> | null) {
  const frames: Record<string, unknown>[] = []
  const fake: DeviceAppApprovalDeps = {
    publish: (_ctx, frame) => {
      frames.push(frame)

      return Promise.resolve()
    },
    register: () => Promise.resolve() as never,
    await: () =>
      Promise.resolve(
        payload
          ? ({ status: 'decided', decision: { payload } } as never)
          : ({ status: 'unanswered', payload: {}, cardText: '' } as never),
      ),
    timeoutMs: 1000,
  }

  return { fake, frames }
}

describe('the device app card', () => {
  test('runs only on an approval, with its own id and the change in it', async () => {
    const { fake, frames } = deps({ decision: 'approved' })

    expect(await approveDeviceAppCall(ctx, card, fake)).toBe(true)
    expect(frames[0]).toMatchObject({
      type: 'tool-input-available',
      toolName: 'device_app',
      input: { mexericaDeviceApp: card },
    })
    expect(String(frames[0]?.toolCallId).startsWith(DEVICE_APP_CARD_PREFIX)).toBe(true)
    expect(frames.map((f) => f.type)).toEqual([
      'tool-input-available',
      'tool-approval-request',
      'tool-output-available',
    ])
  })

  test('a refusal or no answer changes nothing', async () => {
    expect(await approveDeviceAppCall(ctx, card, deps({ decision: 'rejected' }).fake)).toBe(false)
    expect(await approveDeviceAppCall(ctx, card, deps(null).fake)).toBe(false)
  })
})

const path = (id: string) => `/conversations/bot-1/tool-approvals/${id}`

describe('who may answer it', () => {
  type Caller = { session?: boolean; cliToken?: boolean; agentRun?: boolean; preview?: boolean }

  function app(caller: Caller) {
    const root = new Hono<{ Variables: AuthVariables }>()

    root.onError(errorHandler)
    root.use('*', async (c, next) => {
      c.set('userId', 'user-ana')
      if (caller.session !== false) c.set('sessionId', 'web')
      if (caller.cliToken) c.set('cliToken', { id: 't', kind: 'personal' } as never)
      if (caller.agentRun) c.set('agentRun', true)
      if (caller.preview) c.set('previewConversationOwnerUserId', 'user-ana')
      await next()
    })
    root.use(DEVICE_APP_APPROVAL_PATH, deviceAppApprovalGate)
    root.post(DEVICE_APP_APPROVAL_PATH, (c) => c.json({ ok: true }))

    return root
  }

  test('the person in the app answers it', async () => {
    expect(
      (await app({}).request(path(`${DEVICE_APP_CARD_PREFIX}x`), { method: 'POST' })).status,
    ).toBe(200)
  })

  test('a token, a run or a runtime never does', async () => {
    for (const caller of [
      { cliToken: true },
      { agentRun: true },
      { preview: true },
      { session: false },
    ])
      expect(
        (await app(caller).request(path(`${DEVICE_APP_CARD_PREFIX}x`), { method: 'POST' })).status,
      ).toBe(403)
  })

  test('other cards keep the Nuphos rules', async () => {
    expect(
      (await app({ agentRun: true }).request(path('nuphos-x'), { method: 'POST' })).status,
    ).toBe(200)
  })
})
