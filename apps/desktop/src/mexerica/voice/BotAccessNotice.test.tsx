// A Bot's own page: the suspended notice beside the mode, for its owner and for a reader.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

Object.assign(globalThis, {
  window: { addEventListener() {}, removeEventListener() {} },
  localStorage: { getItem: () => 'pt-BR' },
})
mock.module('../../components/agent/panel/composerMenus', () => ({
  BypassControlMenu: () => <button data-control="mode" />,
}))
mock.module('../../components/agent/panel/CredentialSelectorButton', () => ({
  CredentialSelectorButton: () => null,
}))
mock.module('../BotConnectionPolicies', () => ({ BotConnectionPolicies: () => null }))
mock.module('../BotGmailAccess', () => ({ BotGmailAccess: () => null }))
mock.module('../use-gmail-accounts', () => ({ useGmailAccounts: () => undefined }))
mock.module('../../lib/botDetailsPanel', () => ({
  takeBotAccessAsk: () => false,
  useBotAccessAsks: () => 0,
}))
const { BotAccessSection } = await import('../../components/channels/BotAccessSection')

const credentials = {
  value: { allCredentials: true, allDevices: true, deviceIds: [] },
  options: { personalCredentials: [] },
  onChange: () => {},
} as never
const page = (owned: boolean, suspension?: { waiting: boolean; typing: boolean }) =>
  renderToStaticMarkup(
    <BotAccessSection
      credentials={credentials}
      owned={owned}
      bypassControl={{ active: true, onSelect: () => {}, suspension }}
    />,
  )

test('the owner sees the notice beside the mode control, with how to resume when the server says', () => {
  const html = page(true, { waiting: false, typing: true })

  assert.ok(
    html.includes(
      'Acesso total suspenso por um pedido de voz. Digite um novo pedido para retomar.',
    ),
  )
  assert.ok(html.includes('data-control="mode"'))
})

test('a reader sees the neutral notice and gets no control', () => {
  const html = page(false, { waiting: false, typing: false })

  assert.ok(html.includes('Acesso total suspenso por um pedido de voz.'))
  assert.ok(!html.includes('Digite um novo pedido'))
  assert.ok(!html.includes('<button'))
})

test('with nothing suspended the page is as it was, for both', () => {
  for (const owned of [true, false])
    assert.ok(!page(owned).includes('suspenso por um pedido de voz'))
})
