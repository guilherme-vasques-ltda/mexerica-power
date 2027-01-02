import { expect, spyOn, test } from 'bun:test'

import { turnRunner } from '@/lib/agent/turn-runner'
import * as identity from '@/lib/identity'
import * as larkBot from '@/lib/lark/agent-bot'

import { handleLarkMessage } from './handle-message'
import * as transcript from './transcript'
import * as larkTurn from './turn'

import type { ResolvedLarkApp } from '@/lib/lark/installations'
import type { UIMessage } from 'ai'

test('a Lark link stops if its member leaves before or during the queue, then resumes on rejoin', async () => {
  const thread = {
    agentUserId: 'owner',
    teamId: 'team',
    sessionId: 'session',
    createdByLarkOpenId: 'lark-user',
  }
  const app = { ctx: {}, binding: { appId: 'app' }, nuphosTeamId: thread.teamId } as ResolvedLarkApp
  const history: UIMessage[] = [
    { id: 'saved', role: 'assistant', parts: [{ type: 'text', text: 'Earlier answer' }] },
  ]
  let member = false

  using membership = spyOn(identity, 'getTeamMembership').mockImplementation(async () =>
    member ? ({ role: 'EDITOR' } as never) : null,
  )
  using signToken = spyOn(identity, 'signNuphosToken').mockReturnValue('fixture')
  using claimEvent = spyOn(larkBot, 'claimLarkEvent').mockResolvedValue(true)
  using threadLookup = spyOn(larkBot, 'getOrCreateLarkAgentThread').mockResolvedValue({
    thread,
    isNew: false,
  } as Awaited<ReturnType<typeof larkBot.getOrCreateLarkAgentThread>>)
  using markEvent = spyOn(larkBot, 'markLarkEvent').mockResolvedValue(undefined)
  using resolveUser = spyOn(larkTurn, 'resolveLarkUser').mockResolvedValue({
    mapping: { nuphosUserId: thread.agentUserId, enabled: true } as larkBot.LarkUserMapping,
    name: 'Test person',
  })
  using notice = spyOn(larkTurn, 'replyNotice').mockResolvedValue(undefined)
  using build = spyOn(transcript, 'buildMessagesForLarkTurn').mockResolvedValue(history)
  using run = spyOn(larkTurn, 'executeLarkAgentTurn').mockResolvedValue(undefined)
  const waiting = Promise.withResolvers<void>()
  const unqueued = Promise.withResolvers<void>()
  let releases = 0

  using admit = spyOn(turnRunner, 'admitChannelTurn').mockImplementation(async () => {
    waiting.resolve()
    await unqueued.promise

    return {
      mode: 'run',
      carried: [],
      release: () => {
        releases++
      },
    }
  })
  let event = 0
  const send = () =>
    handleLarkMessage(app, {
      header: { event_id: `event-${++event}` },
      event: {
        sender: { sender_id: { open_id: thread.createdByLarkOpenId } },
        message: {
          message_id: `message-${event}`,
          chat_id: 'chat',
          chat_type: 'p2p',
          message_type: 'text',
          content: JSON.stringify({ text: 'Continue this conversation' }),
        },
      },
    })

  const first = send()
  const firstOutcome = await Promise.race([first.then(() => 'blocked'), waiting.promise])

  if (firstOutcome !== 'blocked') unqueued.resolve()
  await first
  expect(claimEvent).toHaveBeenCalledTimes(1)
  expect(resolveUser).toHaveBeenCalledTimes(1)
  expect(membership).toHaveBeenCalledWith(thread.agentUserId, thread.teamId)
  expect(threadLookup).not.toHaveBeenCalled()
  expect(admit).not.toHaveBeenCalled()
  expect(notice.mock.calls.at(-1)?.[2]).toContain('team membership')

  member = true
  const queued = send()

  expect(await Promise.race([queued.then(() => 'finished'), waiting.promise])).toBeUndefined()
  member = false
  unqueued.resolve()
  await queued
  expect(build).not.toHaveBeenCalled()
  expect(run).not.toHaveBeenCalled()
  expect(notice).toHaveBeenCalledTimes(2)
  expect(markEvent.mock.calls).toEqual([
    ['event-1', 'completed'],
    ['event-2', 'completed'],
  ])
  expect(signToken).not.toHaveBeenCalled()
  expect(releases).toBe(1)

  member = true
  await send()
  expect(run.mock.calls[0]?.[0]).toMatchObject({ sessionId: thread.sessionId, messages: history })
})
