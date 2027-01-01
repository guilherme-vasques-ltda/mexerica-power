// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { unsavable } from './savable.ts'
import { cleanUrl, holdsSecret, namesSecret } from './secrets.ts'

import type { SavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

const type = (label: string | undefined, text: string): SavedStep => ({
  action: 'type',
  role: 'AXTextField',
  ...(label && { label }),
  text,
})
const click = (label: string): SavedStep => ({ action: 'click', role: 'AXButton', label })
const why = (...steps: SavedStep[]) => unsavable(steps)?.why ?? null

test('a field for a secret is refused in every language, whatever was typed', () => {
  const fields = [
    'Password',
    'PIN',
    'CVV',
    'Card number',
    'Expiry date',
    'Verification code',
    'Recovery phrase',
    'Security answer',
    'Token',
    'Senha',
    'Código',
    'Validade',
    'CPF',
    'Número do cartão',
    'Resposta secreta',
    'Contraseña',
    'Tarjeta de crédito',
    'Caducidad',
    'Mot de passe',
    'Code de vérification',
    "Date d'expiration",
    'Codice fiscale',
    'Parola chiave',
    'Passwort',
    'Kartennummer',
    'Bestätigungscode',
    'Hasło',
    'Kod',
    'Numer karty',
    'Пароль',
    'Код',
    'Номер карты',
    'Срок действия',
    'Термін дії',
    'Kata sandi',
    'Kode',
    '密码',
    '驗證碼',
    '有效期',
    'パスワード',
    '暗証番号',
    '비밀번호',
    '인증번호',
    'รหัสผ่าน',
    'पासवर्ड',
    'ओटीपी',
    'পাসওয়ার্ড',
    'কোড',
    'پاس ورڈ',
    'کوڈ',
    "Ñe'ẽñemi",
  ]

  for (const field of fields) assert.equal(why(type(field, 'azul')), 'secret', field)
  assert.equal(
    why({ action: 'type', role: 'AXSecureTextField', label: 'Name', text: 'a' }),
    'secret',
  )
})

test('a secret in the text is refused in an ordinary field', () => {
  const texts = [
    '482913',
    '482 913',
    'Mar1a!2024',
    'contraseña: azul',
    'Passwort: blau',
    'mot de passe : bleu',
    'código 482913',
    '4111 1111 1111 1111',
    '529.982.247-25',
    '11.222.333/0001-81',
    '123e4567-e89b-12d3-a456-426614174000',
    'AB12-CD34-EF56',
    'apple river stone cloud tiger lemon chair ocean piano green winter bread',
    'sk-' + 'a1'.repeat(16),
    'eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl',
  ]

  for (const text of texts) assert.equal(why(type('Mensagem', text)), 'secret', text)
  for (const text of ['123', '1234', '20261231']) assert.equal(why(type(undefined, text)), 'secret')
})

test('ordinary text stays', () => {
  const fields: [string | undefined, string][] = [
    ['Mensagem', 'Bom dia, equipe!'],
    ['Para', 'ana.souza@lab.test'],
    ['Data', '31/12/2026'],
    ['Assunto', 'Relatório do 3º trimestre de 2026'],
    ['Quantidade', '12'],
    ['Passageiros', '2'],
    ['Nome', 'Maria da Conceição'],
    ['Postal code', '30110-000'],
    [undefined, 'Lista de compras: pão, leite e café'],
    ['Telefone', '(31) 99999-0000'],
    ['Search', 'iPhone 15 Pro'],
  ]

  for (const [label, text] of fields) assert.equal(why(type(label, text)), null, text)
  assert.equal(namesSecret('Passageiros'), false)
  assert.equal(holdsSecret('bom dia'), false)
})

test('keys drawn on the screen do not spell a code', () => {
  assert.equal(why(...['4', '8', '2', '9'].map(click)), 'secret')
  assert.equal(why(...['1 ou 7', '2 ou 5', '3 ou 9'].map(click)), 'secret')
  assert.equal(why(...['4', '8', '2'].map((digit) => type('Box', digit))), 'secret')
  assert.equal(
    why(...['4', '8', '2'].map((keys): SavedStep => ({ action: 'keys', keys }))),
    'secret',
  )
  assert.equal(why(click('Vendas'), click('2')), null)
})

test('an address keeps the site and the path, and only the site when the path may be a code', () => {
  assert.equal(cleanUrl('https://lab.test/vendas/2026?token=abc#x'), 'https://lab.test/vendas/2026')
  assert.equal(cleanUrl('https://lab.test/magic/9fK2xQ81LmZ0'), 'https://lab.test/')
  assert.equal(cleanUrl('https://lab.test/login/482913'), 'https://lab.test/')
  assert.equal(
    cleanUrl('https://lab.test/docs/meu-relatorio-de-vendas'),
    'https://lab.test/docs/meu-relatorio-de-vendas',
  )
  assert.equal(cleanUrl('https://ana:azul@lab.test/'), null)
  assert.equal(cleanUrl('file:///etc/hosts'), null)
  assert.equal(why({ action: 'open_url', url: 'https://lab.test/a?code=1' }), 'secret')
})

test('what sends, pays or deletes is refused, and so is what the engine does not take', () => {
  for (const label of ['Enviar', 'Send', 'Delete', 'Pagar agora', 'Mover para o Lixo'])
    assert.equal(why(click(label)), 'ends', label)
  assert.equal(why({ action: 'keys', keys: 'cmd+return' }), 'ends')
  assert.equal(why({ action: 'keys', keys: 'cmd+delete' }), 'ends')
  assert.equal(why({ action: 'menu', menu: 'File > Move to Trash' }), 'ends')
  // Alone a Return is only a key. After a message it sends it.
  // It sends whatever was left written in the window.
  assert.equal(why({ action: 'keys', keys: 'return' }), 'ends')
  assert.equal(
    why({ action: 'open_app', app: 'Messenger' }, { action: 'keys', keys: 'return' }),
    'ends',
  )
  assert.equal(why(type('Search', 'Oi'), { action: 'keys', keys: 'return' }), null)
  assert.equal(why(type('Mensagem', 'Oi'), { action: 'keys', keys: 'return' }), 'ends')
  assert.equal(why({ action: 'keys', keys: 'ctrl+cmd+q' }), 'other')
  assert.equal(why(), 'nothing')
  assert.equal(why(...Array<SavedStep>(21).fill(click('Vendas'))), 'long')
})

test('a card or a document is found among other numbers, and dates and phones stay', () => {
  for (const text of [
    '4111 1111 1111 1111 12/29 123',
    '4111111111111111 12/29 123',
    '1 4111 1111 1111 1111',
    '529.982.247-25 12/03/1990',
    '11.222.333/0001-81 30110-000',
  ])
    assert.equal(why(type('Mensagem', text)), 'secret', text)
  for (const text of [
    '31/12/2026 01/01/2027',
    '(31) 99999-0000',
    '2026 2027 2028',
    '10.000,00 20.000,00 30.000,00',
    'Lista: 10 20 30 40 50 60 70',
  ])
    assert.equal(why(type('Mensagem', text)), null, text)
})

test('an address in the middle of a text follows the rule of addresses', () => {
  for (const text of [
    'https://lab.test/magic/9fK2xQ81LmZ0',
    'Veja https://lab.test/reset?c=Ab3dE9.',
    'lab.test/magic/9fK2xQ81LmZ0',
  ])
    assert.equal(why(type('Mensagem', text)), 'secret', text)
  assert.equal(why(type('Mensagem', 'Veja https://lab.test/docs/meu-relatorio, obrigado')), null)
})

test('a short label for a code or an expiry date is a secret too', () => {
  for (const label of ['Cód. de segurança', 'Cod. seguridad', 'MM/AA', 'MM / YY'])
    assert.equal(why(type(label, '123')), 'secret', label)
})

test('a password or a code told in an ordinary message is refused', () => {
  for (const text of (
    'a senha é azul|A senha do Wi-Fi é girassol|my password is hunter2|The Wi-Fi password is blue|' +
    'senha hunter2|password: blue|PIN = 48|la contraseña es azul|le mot de passe est bleu|' +
    'das Passwort ist blau|la password è blu|hasło to zima|пароль: зима|пароль — зима|' +
    'kata sandi adalah biru|पासवर्ड नीला है|密码是abc|パスワードはあおです|비밀번호는 파랑|รหัสผ่านคือฟ้า|' +
    'G-482913|Seu código é G-482913|482.913|4 8 2 9 1 3|4-8-2-9|Use 4 8 2 9 1 3 para entrar|' +
    '1. apple 2. river 3. stone 4. cloud 5. tiger 6. lemon 7. chair 8. ocean 9. piano 10. green 11. winter 12. bread|' +
    '1 apple 2 river 3 stone 4 cloud 5 tiger 6 lemon 7 chair 8 ocean 9 piano 10 green 11 winter 12 bread'
  ).split('|'))
    assert.equal(why(type('Mensagem', text)), 'secret', text)
})

test('the other ways people write one are refused too', () => {
  for (const text of (
    'a senha ficou azul|a senha nova vai ser azul|password will be blue|das WLAN-Passwort heißt blau|' +
    'senha "azul"|password “blue”|pw: blue|pass is hunter|密码就是abc|パスワードは「あお」|G 482913|482·913|' +
    '48 29 13|4/8/2/9/1/3|use 482913 para entrar|quatro oito dois nove'
  ).split('|'))
    assert.equal(why(type('Mensagem', text)), 'secret', text)
  for (const keys of [
    ['Botão 4', 'Botão 8', 'Botão 2'],
    ['Tecla quatro', 'Tecla oito', 'Tecla dois'],
    ['Numpad4', 'Numpad8', 'Numpad2'],
  ])
    assert.equal(why(...keys.map(click)), 'secret', keys[0])
})

test('a message about passwords, numbers and lists with none in it stays', () => {
  for (const text of (
    'Esqueci a senha, pode me ajudar?|Troque a senha e avise a equipe|I forgot my password|' +
    'Reset your password today|O relatório é azul|A-4|R$ 482.913,00|Ligue 3 ou 4 vezes|' +
    'Sala 4, 8 pessoas|Versão 1.2.3|Reunião dia 3/4|1. Abrir 2. Ler 3. Fechar|Você tem 1 minuto?|pin the message to the top|v1.2.3.4|Comprei um carro|Use 3 ovos|Botão azul|31/12/2026 01/01/2027|Um ou dois por dia'
  ).split('|'))
    assert.equal(why(type('Mensagem', text)), null, text)
})

test('keys drawn on the screen are known by their names too', () => {
  assert.equal(why(...['Dígito 4', 'Dígito 8', 'Dígito 2'].map(click)), 'secret')
  assert.equal(why(...['quatro', 'oito', 'dois'].map(click)), 'secret')
  assert.equal(why(...['Página 4', 'Página 8', 'Página 2'].map(click)), null)
})
