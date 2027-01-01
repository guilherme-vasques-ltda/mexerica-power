// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Every value here is invented.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { unsavable } from './savable.ts'
import { asksSecret, cleanUrl, holdsSecret } from './secrets.ts'

import type { SavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

export const SECRET_TEXTS = [
  'Mar1a!2024',
  'contraseña: x',
  'Passwort: x',
  'mot de passe : x',
  'código 482913',
  'a senha é laranja',
  'apple river stone cloud table chair green house light paper mouse north',
  '4111 1111 1111 1111',
  'pague com 4111-1111-1111-1111 hoje',
  '529.982.247-25',
  'CPF 52998224725 1',
  '11.222.333/0001-81',
  '3f2b8c1a-9d4e-4f6a-b7c2-1a2b3c4d5e6f',
  'abc123def456ghi789jkl012mno',
  ['sk', 'abcdefghij0123456789abcd'].join('-'),
  'https://person:hunter@example.com/',
  'パスワード: abc',
  '密码：abc',
]
export const ORDINARY_TEXTS = [
  'Bom dia, equipe!',
  'ana@example.com',
  '12/03/2027',
  '2027-03-12',
  '(11) 98765-4320',
  'Reunião às 15h na sala 302',
  'O relatório ficou pronto',
]

const field = (label: string, text: string): SavedStep => ({
  action: 'type',
  role: 'AXTextField',
  label,
  text,
})

test('secrets are seen and ordinary text is not', () => {
  for (const text of SECRET_TEXTS) assert.equal(holdsSecret(text), true, text)
  for (const text of ORDINARY_TEXTS) assert.equal(holdsSecret(text), false, text)
})

test('a field named for a secret takes nothing, whatever is typed', () => {
  for (const label of [
    'Código',
    'CVV',
    'PIN',
    'Validade',
    'Expiry date',
    'Password',
    'Contraseña',
    'Passwort',
    'Mot de passe',
    'Número do cartão',
    'CPF',
    'Documento',
    'Resposta de segurança',
    'Recovery phrase',
    'API key',
    'Пароль',
    '密码',
    '비밀번호',
    'รหัสผ่าน',
    'पासवर्ड',
  ])
    assert.equal(asksSecret('AXTextField', [label]), true, label)
  assert.equal(asksSecret('AXSecureTextField', []), true)
  for (const label of ['Name', 'To', 'Para', 'Telefone', 'Assunto', 'Mensagem'])
    assert.equal(asksSecret('AXTextField', [label]), false, label)
  for (const step of [field('Código', '123456'), field('CVV', '123'), field('PIN', '4821')])
    assert.equal(unsavable([step]), 'secret')
})

test('a code in a field with no name, or typed a key at a time, is refused', () => {
  assert.equal(unsavable([{ action: 'type', role: 'AXTextArea', text: '482 913' }]), 'secret')
  const key = (keys: string): SavedStep => ({ action: 'keys', keys })
  const button = (label: string): SavedStep => ({ action: 'click', role: 'AXButton', label })

  assert.equal(unsavable([key('4'), key('8'), key('2')]), 'secret')
  assert.equal(unsavable([button('4'), button('8'), button('2')]), 'secret')
  assert.equal(unsavable([button('4'), button('8')]), null)
  assert.equal(unsavable([key('cmd+1'), key('cmd+2'), key('cmd+3')]), null)
})

test('a secret in a name of a control, a menu, an app or an address is refused', () => {
  for (const step of [
    { action: 'click', role: 'AXButton', label: '529.982.247-25' },
    { action: 'menu', menu: 'Keys > abc123def456ghi789jkl012mno' },
    { action: 'open_app', app: 'token: abc' },
    { action: 'open_url', url: 'https://example.com/?q=1' },
    { action: 'click', role: 'AXButton', label: 'Send to [redacted]' },
  ] satisfies SavedStep[])
    assert.equal(unsavable([step]), 'secret')
})

test('an address keeps its origin and path, and only the origin when the path may be a key', () => {
  assert.equal(cleanUrl('https://example.com/docs/start?x=1#y'), 'https://example.com/docs/start')
  for (const url of [
    'https://example.com/magic/abcdefgh',
    'https://example.com/invite/Zq9',
    'https://example.com/reset/now',
    'https://example.com/d/a1b2c3d4e5f6g7h8i9',
    'https://example.com/u;jsessionid=1',
  ])
    assert.equal(cleanUrl(url), 'https://example.com/', url)
  for (const url of ['file:///etc/passwd', 'https://a:b@example.com/', 'not an address'])
    assert.equal(cleanUrl(url), null, url)
})

test('what sends, pays or deletes is not savable', () => {
  const click = (label: string): SavedStep => ({ action: 'click', role: 'AXButton', label })

  for (const step of [
    click('Send'),
    click('Delete'),
    click('Move to Trash'),
    click('Pagar agora'),
    { action: 'menu', menu: 'File > Move to Trash' },
    { action: 'keys', keys: 'cmd+return' },
    { action: 'keys', keys: 'cmd+delete' },
    { action: 'keys', keys: 'return' },
  ] satisfies SavedStep[])
    assert.equal(unsavable([step]), 'ends', JSON.stringify(step))
  assert.equal(
    unsavable([
      { action: 'open_app', app: 'Messages' },
      field('Message', 'oi'),
      { action: 'keys', keys: 'return' },
    ]),
    'ends',
  )
  assert.equal(
    unsavable([
      { action: 'open_app', app: 'Notes' },
      { action: 'type', role: 'AXTextArea', text: 'oi' },
      { action: 'keys', keys: 'return' },
    ]),
    null,
  )
  assert.equal(unsavable([]), 'nothing')
  assert.equal(unsavable(Array.from({ length: 21 }, () => click('News'))), 'other')
})
