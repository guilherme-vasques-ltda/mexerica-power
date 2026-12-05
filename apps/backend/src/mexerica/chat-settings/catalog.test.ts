import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { SETTINGS } from './catalog'
import { decisionText, view } from './outcome'

import type { SettingProposal } from './store'

const now = new Date('2026-12-05T12:00:00Z')

function proposal(setting: string, before: string, after: string): SettingProposal {
  return {
    _id: new ObjectId(),
    teamId: 'team-1',
    sessionId: 'bot-1',
    forUserId: 'owner',
    setting,
    botId: 'trigger-1',
    lock: 'lock',
    targetName: 'Nightly',
    before,
    beforeDisplay: before,
    after,
    afterDisplay: after,
    status: 'open',
    createdAt: now,
    expiresAt: new Date(now.getTime() + 60_000),
  } as SettingProposal
}

test('the instructions, the team name and an automation switch are proposed, not screen-only', () => {
  const kinds = new Map(SETTINGS.map((setting) => [setting.id, setting.kind]))

  expect(kinds.get('bot.instructions')).toBe('propose')
  expect(kinds.get('team.name')).toBe('propose')
  expect(kinds.get('automation.enabled')).toBe('propose')
  expect(kinds.get('team.ownership')).toBe('screen')
  expect(kinds.get('keys')).toBe('screen')
})

test("an automation's on or off is shown in the card's language, the stored value stays", () => {
  const switched = proposal('automation.enabled', 'off', 'on')

  expect(view(switched, 'pt-BR', now)).toMatchObject({ before: 'Desligada', after: 'Ligada' })
  expect(view(switched, 'en-US', now)).toMatchObject({ before: 'Off', after: 'On' })
  expect(switched.after).toBe('on')
  expect(view(proposal('team.name', 'Lab', 'Lab 2'), 'pt-BR', now)).toMatchObject({
    before: 'Lab',
    after: 'Lab 2',
  })
})

test('what the Bot is told never names a tool', () => {
  for (const outcome of ['done', 'failed', 'refused', 'expired', 'changed'] as const) {
    expect(decisionText(proposal('team.name', 'Lab', 'Lab 2'), outcome)).not.toMatch(
      /mexerica_|mcp__/,
    )
  }
})
