import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { BOT_TABS } from './route'

import type { BotTab } from './route'

const SECTIONS = {
  '../../components/channels/BotGuestChatsSection': 'BotGuestChatsSection',
  '../../components/channels/BotRuntimeSection': 'BotRuntimeSection',
  '../bot-initiative/BotInitiativeSection': 'BotInitiativeSection',
  '../bot-packages/BotPackageSection': 'BotPackageSection',
  '../bot-packs/BotPacksSection': 'BotPacksSection',
  '../bot-tools/BotToolsSection': 'BotToolsSection',
  '../files/BotFiles': 'BotFilesSection',
  '../images/BotImagesSection': 'BotImagesSection',
  '../research/BotResearchSection': 'BotResearchSection',
  '../reserved-bots/ReservedSection': 'ReservedSection',
  '../voice/BotAudioToolsSection': 'BotAudioToolsSection',
  '../voice/BotVoiceCostSection': 'BotVoiceCostSection',
  '../voice/BotVoiceSection': 'BotVoiceSection',
  '../whatsapp/WhatsappSection': 'BotWhatsappSection',
}

for (const [path, name] of Object.entries(SECTIONS))
  mock.module(path, () => ({ [name]: () => <i>{name}</i> }))
mock.module('../plan-status-approval/use-status-rules', () => ({ useStatusRules: () => null }))

const { BotSettingsSections } = await import('./BotSettingsSections')

const shown = (tab?: BotTab) =>
  [
    ...renderToStaticMarkup(
      <BotSettingsSections
        teamId="team"
        bot="bot"
        owned
        readable
        runtime={undefined}
        listed={undefined}
        tab={tab}
      />,
    ).matchAll(/<i>(\w+)<\/i>/g),
  ].map(([, name]) => name)

test('the chat shows every section, and the editor shows each one on exactly one tab', () => {
  const all = Object.values(SECTIONS).sort()

  assert.deepEqual(shown().sort(), all)
  assert.deepEqual(BOT_TABS.flatMap((tab) => shown(tab)).sort(), all)
})

test('the package of a Bot sits beside its connections', () => {
  assert.deepEqual(shown('connections'), [
    'BotWhatsappSection',
    'BotPackageSection',
    'BotPacksSection',
  ])
})
