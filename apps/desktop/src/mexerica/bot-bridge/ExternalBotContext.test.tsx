import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { ExternalBotContext } from './ExternalBotContext'
import { ExternalBotHint } from './ExternalBotHint'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { BridgeGrant } from '../../../shared/mexerica/bot-bridge-receipts'

const channel = '22222222-2222-4222-8222-222222222222'
const link = (
  name: string,
  providerId: BridgeLink['providerId'],
  grant: Partial<BridgeGrant>,
): BridgeLink => ({
  id: name,
  name,
  provider: name,
  providerId,
  activation: 'manual',
  account: 'Fixture',
  conversations: [{ channel, kind: 'room', ...grant }],
})

const render = (bots: BridgeLink[]) => ({
  header: renderToStaticMarkup(
    <ExternalBotContext bots={bots} channel={channel} onOpen={() => undefined} />,
  ),
  hint: renderToStaticMarkup(<ExternalBotHint bots={bots} channel={channel} />),
})

test('the Room status and guidance follow the unique active link with a pending request', () => {
  const target = link('Muse 2', 'muse', { pendingCount: 1, lastCheckInAt: null })
  const paused = link('Dots', 'dots', { pendingCount: 2, paused: true })
  const idle = link('Grok', 'grok', { pendingCount: 0, waiting: true })

  for (const order of [
    [target, paused, idle],
    [idle, paused, target],
    [paused, target, idle],
  ]) {
    const { header, hint } = render(order)

    expect(header).toContain('Muse 2')
    expect(header).toContain('Pending requests: 1')
    expect(hint).toContain('Ask Muse 2 to check in manually.')
  }
})

test('two links with pending requests show the total without guidance to either link in any order', () => {
  const muse = link('Muse', 'muse', { pendingCount: 1 })
  const dots = link('Dots', 'dots', { pendingCount: 2 })

  for (const order of [
    [muse, dots],
    [dots, muse],
  ]) {
    const { header, hint } = render(order)

    expect(header).toContain('Connections')
    expect(header).toContain('Pending requests: 3')
    expect(hint).toBe('')
  }
})

test('the oldest server can use the last accepted request only for a unique link', () => {
  const grok = link('Grok', 'grok', {})
  const muse = link('Muse', 'muse', {})
  const show = (bots: BridgeLink[], id: string) =>
    renderToStaticMarkup(
      <ExternalBotHint bots={bots} channel={channel} lastAsk={{ link: 'Muse', channel: id }} />,
    )

  expect(show([muse], channel)).toContain('Ask Muse to check in manually.')
  expect(show([muse], 'other-room')).toBe('')
  expect(show([grok, muse], channel)).toBe('')
  expect(show([muse, grok], channel)).toBe('')
})

test('Dots shows its real consultation and its overdue schedule together', () => {
  const dots = {
    ...link('Dots', 'dots', { lastCheckInAt: '2020-01-01T00:00:00Z' }),
    schedule: { from: 0, to: 23, timeZone: 'UTC' },
  }
  const { header } = render([dots])

  expect(header).toContain('Last check-in in this conversation:')
  expect(header).toContain('No check-in since')
})
