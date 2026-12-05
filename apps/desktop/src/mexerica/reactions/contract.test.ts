import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  NO_REACTION_CAPABILITIES,
  parseBotReactionsPreference,
  parseReactionCapabilities,
} from './contract.ts'
import { BOT_REACTIONS_SECTION, withReactionSettings } from './settings-nav.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav.ts'

describe('the app asks the server before showing reactions', () => {
  test('an old server, or one with reactions off, announces nothing: all off', () => {
    assert.deepEqual(parseReactionCapabilities({}), NO_REACTION_CAPABILITIES)
    assert.deepEqual(parseReactionCapabilities(null), NO_REACTION_CAPABILITIES)
    assert.deepEqual(parseReactionCapabilities({ queueFirst: true }), NO_REACTION_CAPABILITIES)
  })

  test('only true turns a part on, and the switch needs reactions', () => {
    assert.deepEqual(parseReactionCapabilities({ reactions: true, botReactionsSetting: true }), {
      reactions: true,
      botReactionsSetting: true,
    })
    assert.deepEqual(
      parseReactionCapabilities({ reactions: 'yes', botReactionsSetting: true }),
      NO_REACTION_CAPABILITIES,
    )
    assert.deepEqual(parseReactionCapabilities({ reactions: true }), {
      reactions: true,
      botReactionsSetting: false,
    })
  })

  test('the bot reacts unless the person said no', () => {
    assert.deepEqual(parseBotReactionsPreference({ botReactions: false }), { botReactions: false })
    assert.deepEqual(parseBotReactionsPreference({ botReactions: true }), { botReactions: true })
    assert.deepEqual(parseBotReactionsPreference({}), { botReactions: true })
  })
})

describe('the switch is in My preferences only where the server offers it', () => {
  const groups = [
    { label: 'Preferences', items: [{ key: 'preferences.instructions', label: 'x' }] },
    { label: 'Account', items: [{ key: 'account.profile', label: 'y' }] },
  ] as unknown as SettingsNavGroup[]
  const keys = (list: SettingsNavGroup[]) => list.flatMap((g) => g.items.map((i) => i.key))

  test('offered', () => {
    assert.deepEqual(
      keys(withReactionSettings(groups, { reactions: true, botReactionsSetting: true })),
      ['preferences.instructions', BOT_REACTIONS_SECTION, 'account.profile'],
    )
  })

  test('not offered', () => {
    assert.equal(withReactionSettings(groups, NO_REACTION_CAPABILITIES), groups)
  })
})
