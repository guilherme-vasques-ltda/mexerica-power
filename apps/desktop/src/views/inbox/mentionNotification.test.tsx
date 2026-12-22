import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ChannelMention } from '../../api'

const asked: Record<string, unknown>[] = []

mock.module('../../api', () => ({
  api: {
    agentNotifyMention: async (args: Record<string, unknown>) => void asked.push(args),
  },
}))

const { useMentionNotifications } = await import('./mentionNotification')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')

const mention = (messageId: string) =>
  ({
    messageId,
    channelId: 'chan-1',
    title: 'General',
    text: 'hi',
    sender: { name: 'Ana' },
  }) as unknown as ChannelMention

test('a new mention is announced with the account of the window that found it', async () => {
  const dom = new Window()

  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  Object.assign(dom, { api: { apiUrlSync: () => 'https://api.example.test' } })
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const Probe = ({ list }: { list: ChannelMention[] }) => {
    useMentionNotifications('team-a', list)

    return null
  }
  const draw = (user: { id: string } | null, list: ChannelMention[]) =>
    act(async () => {
      root.render(
        createElement(CurrentUserContext, { value: user as never }, createElement(Probe, { list })),
      )
    })

  await draw({ id: 'u1' }, [mention('m0')])
  await draw({ id: 'u1' }, [mention('m0'), mention('m1')])
  assert.deepEqual(
    asked.map((args) => [args.messageId, args.owner]),
    [['m1', 'u1@https://api.example.test']],
  )
  await draw(null, [mention('m0'), mention('m1'), mention('m2')])
  assert.equal(asked.at(-1)?.owner, undefined)
  await act(async () => root.unmount())
})
