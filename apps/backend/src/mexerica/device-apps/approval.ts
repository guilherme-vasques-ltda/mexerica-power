// The card for a device app change or the location (MEP-194). The bot's turn waits on it while
// the person answers in the app, through Mexerica's own route that takes only their session: no
// token, agent run or runtime can answer it, and Full Access never skips it.
import { randomUUID } from 'node:crypto'

import { rememberCardWords } from '@/mexerica/voice/relay/card-words'

import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'

import { mongoDeviceAppCardStore } from './cards'

import type { DeviceAppCard, DeviceAppCardStore } from './cards'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export type { DeviceAppCard } from './cards'

export const DEVICE_APP_TOOL = 'device_app'

/** How long a card stays open. */
export const DEVICE_APP_CARD_TTL_MS = 2 * 60_000

export type DeviceAppApprovalDeps = {
  publish: typeof publishPreviewFrame
  store: () => DeviceAppCardStore
  now: () => Date
  sleep: (ms: number) => Promise<void>
  ttlMs: number
  pollMs: number
}

const defaults: DeviceAppApprovalDeps = {
  publish: publishPreviewFrame,
  store: mongoDeviceAppCardStore,
  now: () => new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ttlMs: DEVICE_APP_CARD_TTL_MS,
  pollMs: 1000,
}

/** True only when the person approved this one call in its card; the approval is then spent. */
export async function approveDeviceAppCall(
  ctx: PreviewToolContext,
  target: { deviceId: string },
  card: DeviceAppCard,
  overrides: Partial<DeviceAppApprovalDeps> = {},
): Promise<boolean> {
  const deps = { ...defaults, ...overrides }
  const store = deps.store()
  const id = randomUUID()
  const createdAt = deps.now()
  const expiresAt = new Date(createdAt.getTime() + deps.ttlMs)
  const publish = (frame: Record<string, unknown>) =>
    deps.publish(ctx, { toolCallId: `mexerica-device-app-${id}`, ...frame }).catch(() => {})

  await store.create({
    _id: id,
    userId: ctx.userId,
    teamId: ctx.teamId,
    botId: ctx.sessionId,
    deviceId: target.deviceId,
    status: 'open',
    createdAt,
    expiresAt,
  })
  rememberCardWords(
    id,
    [
      card.operation,
      card.item?.title && JSON.stringify(card.item.title),
      `in ${card.app} on ${card.device}`,
    ]
      .filter(Boolean)
      .join(' '),
  )
  await publish({
    type: 'tool-input-available',
    toolName: DEVICE_APP_TOOL,
    input: { mexericaDeviceApp: { cardId: id, expiresAt: expiresAt.toISOString(), ...card } },
  })
  let status = await store.status(id)

  while (status === 'open' && deps.now() < expiresAt) {
    await deps.sleep(deps.pollMs)
    status = await store.status(id)
  }
  if (status === 'open') await store.expire(id)
  const approved = status === 'approved' && (await store.consume(id))

  await publish(
    approved
      ? { type: 'tool-output-available', output: { approved } }
      : { type: 'tool-output-error', errorText: 'Not approved' },
  )

  return approved
}
