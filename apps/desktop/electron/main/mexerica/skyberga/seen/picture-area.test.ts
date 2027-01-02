import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pictureArea } from './picture-area.ts'

import type { AxSnapshot } from '../ax-resolver.ts'

const windowFrame = { x: 0, y: 0, width: 1000, height: 800 }
const page = { x: 0, y: 100, width: 1000, height: 700 }

function shown(changes: Partial<AxSnapshot>, ...parts: [role: string, label?: string][]) {
  const nodes = [['AXWebArea', changes.windowTitle] as const, ...parts].map(
    ([role, label], at) => ({
      index: at + 1,
      parent_index: at ? 1 : null,
      depth: at ? 1 : 0,
      role,
      label,
      frame: page,
      element_token: `t:${String(at)}`,
    }),
  )

  return pictureArea({
    snapshot_id: 'read',
    pid: 7,
    window_id: 1,
    frontmost: true,
    observedAt: 0,
    surfaceIdentity: 'window',
    windowFrame,
    displayId: '1',
    scale: 2,
    appName: 'Google Chrome',
    bundleId: 'com.google.Chrome',
    windowTitle: 'Page',
    site: 'https://page.test',
    nodes,
    ...changes,
  })
}

const TEXT = 'AXStaticText'
const FIELD = 'AXTextField'

test('an ordinary page gives a picture of the page alone', () => {
  assert.deepEqual(shown({}, ['AXImage'], ['AXButton', 'Directions']), page)
  for (const text of ['Fill #FF8800', '#333333', 'Order #482913'])
    assert.deepEqual(shown({}, [TEXT, text], [FIELD, 'Name']), page, text)
})

test('a secret written on the page, or a field that asks for one, gives none', () => {
  const pages: [role: string, label?: string][][] = [
    [[TEXT, 'Seu código de verificação é 482913']],
    [[TEXT, 'Your verification code is 482913']],
    [[TEXT, 'Seu código de verificação é #482913']],
    [
      [TEXT, 'Código'],
      [TEXT, '#482913'],
    ],
    [[TEXT, '4111 1111 1111 1111']],
    [[TEXT, 'Senha: girassol22']],
    [['AXSecureTextField']],
    [[FIELD, 'Senha']],
    [[FIELD, 'Password']],
    [[FIELD, 'Code de vérification']],
    [[FIELD, 'Bestätigungscode']],
    [
      [TEXT, 'Código de verificação'],
      [FIELD, ''],
    ],
  ]

  for (const parts of pages) assert.equal(shown({}, ...parts), null, JSON.stringify(parts))
})

test('money, vaults, tests of a person and pages inside the page give none', () => {
  for (const [windowTitle, site] of [
    ['PayPal', 'https://www.paypal.com'],
    ['Mercado Pago', 'https://www.mercadopago.com.br'],
    ['Conta', 'https://www.itau.com.br'],
    ['Autoatendimento', 'https://www.bb.com.br'],
    ['Extrato', 'https://internetbanking.caixa.gov.br'],
    ['Conta', 'https://web.c6bank.com.br'],
    ['Bitwarden Web Vault', 'https://vault.bitwarden.com'],
  ])
    assert.equal(shown({ windowTitle, site }, [TEXT, 'Saldo']), null, site)
  assert.equal(shown({ appName: 'BTG Pactual', bundleId: 'com.btgpactual.app' }), null)
  for (const label of [
    'Verify you are human',
    'Confirme que você é humano',
    'Sou humano',
    'Não sou um robô',
  ])
    assert.equal(shown({}, ['AXCheckBox', label]), null, label)
  assert.equal(shown({}, ['AXWebArea', '']), null)
})
