import assert from 'node:assert/strict'
import { test } from 'node:test'

import { settingsNavGroups } from '../../views/settings/settingsNav.ts'

import { VOICE_SETTINGS_SECTION, withVoiceSettings } from './settings-nav.ts'
import { pickedVoiceProvider } from './voice-to-text.ts'

const offer = {
  version: 1 as const,
  call: [],
  keys: [],
  realtime: [],
  tts: [],
  stt: [],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const keys = (groups: ReturnType<typeof settingsNavGroups>) =>
  groups.flatMap((group) => group.items.map((item) => item.key))

test('Voice stays out of Settings on a server without voice', () => {
  const groups = settingsNavGroups('user')

  assert.equal(withVoiceSettings(groups, null), groups)
})

test('Voice stays in Settings while a saved key remains, so it can be removed', () => {
  const user = keys(withVoiceSettings(settingsNavGroups('user'), null, true))

  assert.equal(user.filter((key) => key === VOICE_SETTINGS_SECTION).length, 1)
})

test('Voice joins the account settings once, when the server offers it', () => {
  const user = keys(withVoiceSettings(settingsNavGroups('user'), offer))
  const team = keys(withVoiceSettings(settingsNavGroups('team'), offer))

  assert.equal(user.filter((key) => key === VOICE_SETTINGS_SECTION).length, 1)
  assert.equal(user.indexOf(VOICE_SETTINGS_SECTION), user.indexOf('account.vault') + 1)
  assert.equal(team.includes(VOICE_SETTINGS_SECTION), false)
})

test('Voice stays in Settings while a provider is picked, even with no offer and no key', () => {
  const picked = pickedVoiceProvider('google')
  const user = keys(withVoiceSettings(settingsNavGroups('user'), null, picked))

  assert.equal(user.filter((key) => key === VOICE_SETTINGS_SECTION).length, 1)
  assert.equal(pickedVoiceProvider('server'), false)
  assert.equal(pickedVoiceProvider(null), false)
})
