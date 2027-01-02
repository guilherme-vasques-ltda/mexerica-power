import { expect, test } from 'bun:test'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'

import { answersByItsMaker, pictureOf, seerOf } from './seen-picture'
import { stepResult } from './step-report'

const ref = (deviceId: string) => ({ userId: 'owner', deviceId, provider: 'claude-code' }) as const
const turn = {
  userId: 'owner',
  turnHuman: true,
  turnOrigin: 'user',
  callerTurnOrigin: 'user',
} as const
const chat = { userId: 'owner', generalAccess: 'none', agentRuntime: 'claude-code' } as const
const id = '0b9f6a52-6c0e-4b0b-9a53-3f2f6f1f8a11'

test('a picture goes only in a conversation nobody else reads, in its owner’s own turn', () => {
  expect(seerOf(turn, chat)).toBe('Claude')
  for (const change of [
    { generalAccess: 'view' as const },
    { generalAccess: undefined },
    { participantIds: ['guest'] },
    { kind: 'channel' as const },
    { userId: 'other' },
  ])
    expect(seerOf(turn, { ...chat, ...change })).toBeNull()
  for (const change of [
    { turnHuman: false },
    { turnOrigin: 'trigger' as const },
    { callerTurnOrigin: undefined },
    { conversationOwnerUserId: 'other' },
  ])
    expect(seerOf({ ...turn, ...change }, chat)).toBeNull()
})

test('an agent that may use any service gets no picture', () => {
  for (const agentRuntime of ['opencode', 'custom', 'mexerica-engine', undefined] as const)
    expect(seerOf(turn, { ...chat, agentRuntime })).toBeNull()
})

test('the picture is an image beside the text, and its data is nowhere else', () => {
  const report = { status: 'done', steps: [{ index: 0, status: 'done' }], screen: null }
  const told = stepResult({ ...report, picture: { id, data: 'QUJD', width: 1, height: 1 } })
  const [text, image] = told.content

  expect(image).toEqual({ type: 'image', data: 'QUJD', mimeType: 'image/jpeg' })
  expect(JSON.stringify(text)).toContain(id)
  expect(JSON.stringify(text)).not.toContain('QUJD')
  expect(told.structuredContent).toBeUndefined()
  expect(stepResult(report).structuredContent).toBeDefined()
  for (const wrong of [null, { id: 'x', data: 'QUJD' }, { id, data: '<svg>' }, { id, data: 1 }])
    expect(pictureOf(wrong)).toBeNull()
})

test('the service is known only when a computer of the person tells it is the one of the maker', async () => {
  const mine = async ({ deviceId }: { deviceId: string }) => deviceId === 'mine'
  const chat = { agentRuntime: 'claude-code', runtimeId: localRuntimeId(ref('mine')) } as const
  const told = async () => ({ makersService: true }) as const

  expect(await answersByItsMaker(chat, mine, told)).toBe(true)
  expect(await answersByItsMaker(chat, mine, async () => ({}))).toBe(false)
  expect(await answersByItsMaker(chat, mine, async () => undefined)).toBe(false)
  expect(await answersByItsMaker({ ...chat, agentRuntime: 'codex' }, mine, told)).toBe(false)
  for (const runtimeId of [undefined, 'cloud', localRuntimeId(ref('shared'))])
    expect(await answersByItsMaker({ ...chat, runtimeId }, mine, told)).toBe(false)
})
