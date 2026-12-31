import { describe, expect, test } from 'bun:test'

import { NetworkDevtoolsTracker } from '../src/background/network-devtools'
import { isSensitiveField, redactSecretsInText, redactUrl } from '../src/shared/sensitive'

describe('fields only the person fills in, in Portuguese and Spanish', () => {
  test.each([
    'senha',
    'novaSenha',
    'codigoDeSenha',
    'Confirme sua senha',
    'Contraseña',
    'contrasena',
    'clave',
    'Clave secreta',
    'Cartão',
    'cartao',
    'Tarjeta',
    'num_cartao',
    'numeroCartao',
    'Número do cartão',
    'Nº do cartão',
    'Número de la tarjeta',
    'Número de tu tarjeta',
    'Cartão de crédito',
    'tarjeta_credito',
    'Validade do cartão',
    'Vencimiento de la tarjeta',
    'CVV',
    'cvc2',
    'Código de segurança',
    'codigoSeguranca',
    'cod_seguranca',
    'cód. seg.',
    'Código de seguridad',
    'Código de verificação',
    'codVerificacao',
    'Código de verificación',
    'Código de confirmação',
    'Código recebido por SMS',
    'Código de acesso',
    'Token',
    'user_pass',
    'mot de passe',
    'cardNumber',
    'cardInfo',
    'pin_code',
    'loginOtp',
    'passAgain',
    'passAtual',
    'passAdmin',
    'claveLogin',
    'secretResponse',
    'otpArray',
    'pinCode',
  ])('%s', (name) => {
    expect(isSensitiveField({ tag: 'input', type: 'text', name })).toBe(true)
    expect(isSensitiveField({ tag: 'input', type: 'text', placeholder: name })).toBe(true)
    expect(isSensitiveField({ tag: 'input', type: 'text', shown: name })).toBe(true)
  })

  test.each([
    'Código postal',
    'codigo_postal',
    'Código do produto',
    'Código de producto',
    'Clave de producto',
    'Clave del producto',
    'Palabras clave',
    'Palavra-chave',
    'Código',
    'Código do cupom',
    'Cupom de desconto',
    'Cupón',
    'Código promocional',
    'Código de barras',
    'Código do país',
    'Código do segurado',
    'Código verificador',
    'Código de rastreio',
    'Validade',
    'Validade da CNH',
    'Vencimento da fatura',
    'Número do cartão SUS',
    'Cartão de embarque',
    'Cartão fidelidade',
    'Tarjeta de identidad',
    'Título do cartão',
    'Insira um título para este cartão',
    'Nome no cartão',
    'CPF do titular do cartão',
    'Nome do passageiro',
    'Passaporte',
    'Pasajero',
    'Secretaria',
    'Secretário',
    'Cardápio',
    'Desenhar',
    'CPF',
    'CEP',
    'E-mail',
    'Chave Pix',
    'shopping',
    'hotProducts',
  ])('%s is a common field', (name) => {
    expect(isSensitiveField({ tag: 'input', type: 'text', name })).toBe(false)
    expect(isSensitiveField({ tag: 'input', type: 'text', placeholder: name })).toBe(false)
    expect(isSensitiveField({ tag: 'input', type: 'text', shown: name })).toBe(false)
  })

  test('a date next to a card, and a code the page says it sent', () => {
    const date = { tag: 'input', type: 'text', placeholder: 'Validade (MM/AA)' }
    const code = { tag: 'input', type: 'tel', shown: 'Digite o código' }

    expect(isSensitiveField(date)).toBe(false)
    expect(isSensitiveField({ ...date, besideCard: true })).toBe(true)
    expect(isSensitiveField({ ...code, short: true, around: 'Estoque Produto' })).toBe(false)
    expect(isSensitiveField({ ...code, short: true, around: 'Enviamos por SMS' })).toBe(true)
  })
})

/** Put together here, so no scanner takes them for real keys. */
const JWT = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'c2lnbmF0dXJlLWZha2U'].join('.')
const LIVE = ['sk', 'live', 'FAKE0fake1FAKE2fake3'].join('_')
const RANDOM = 'aB3dE5fG7hJ9kL1mN3pQ5rS7'

describe('addresses in the network log', () => {
  test.each([
    ['https://ana:hunter2pass@site.example/x', 'hunter2pass'],
    ['https://site.example/x?access_token=abc123&page=2', 'abc123'],
    ['https://site.example/x?user%5Bpassword%5D=abc123', 'abc123'],
    ['https://site.example/x?senha=abc123', 'abc123'],
    ['https://site.example/x?clave=abc123', 'abc123'],
    ['https://site.example/x?key=abc123', 'abc123'],
    ['https://site.example/x?sid=abc123', 'abc123'],
    ['https://bucket.example/f.pdf?X-Amz-Expires=60&X-Amz-Signature=abc123', 'abc123'],
    ['https://site.example/back?code=abc123&state=zz', 'abc123'],
    ['https://site.example/back#id_token=abc123', 'abc123'],
    [`https://site.example/x?q=${JWT}`, JWT],
    [`https://site.example/hooks/T00/B00/${RANDOM}`, RANDOM],
    ['https://site.example/reset-password/0f3a9c1d5e7b2468ace0', '0f3a9c1d5e7b2468ace0'],
    ['https://site.example/x?next=https%3A%2F%2Fb.example%2F%3Ftoken%3Dabc123', 'abc123'],
  ])('%s', (url, secret) => {
    const masked = redactUrl(url)

    expect(masked).not.toContain(secret)
    expect(masked).toContain('REDACTED')
    expect(masked).toMatch(/^https:\/\//)
  })

  test.each([
    'https://api.example/v1/orders?page=2&code=BR&sort=date#top',
    'https://api.example/products/6f1c2d3e-1111-4222-8333-944455556666',
    'https://cdn.example/main.3f2a9c1d5e7b2468ace0.js?v=12',
    'https://api.example/search?q=chave+de+fenda&next=/cart',
  ])('%s stays as it is', (url) => {
    expect(redactUrl(url)).toBe(url)
  })

  test('the tracker keeps only the masked address, and still finds it by the rest', () => {
    const tracker = new NetworkDevtoolsTracker()

    tracker.onCdpEvent(1, 'Network.requestWillBeSent', {
      requestId: 'r',
      type: 'Fetch',
      request: { url: 'https://api.example/orders?page=2&api_key=abc123', method: 'GET' },
    })
    const [request] = tracker.read(1, 'orders').requests

    expect(request!.url).toBe('https://api.example/orders?page=2&api_key=[REDACTED]')
  })
})

describe('responses and console', () => {
  test.each([
    ['{"accessToken":"abc123xyz"}', 'abc123xyz'],
    ['{"user_password": "a\\"b abc123xyz"}', 'abc123xyz'],
    ['{"senha":"abc123xyz"}', 'abc123xyz'],
    ['{"pin":4821}', '4821'],
    ['{"contraseña":"abc123xyz"}', 'abc123xyz'],
    ['{"clave":"abc123xyz"}', 'abc123xyz'],
    ['{"numeroCartao":4000123412341234}', '4000123412341234'],
    ['postgres://ana:abc123xyz@db.example/x', 'abc123xyz'],
    ['{"name":"password","value":"abc123xyz"}', 'abc123xyz'],
    ['{"cvv":123}', '123'],
    ['{"sessionId":"abc123xyz"}', 'abc123xyz'],
    ['{"refreshTokens":["abc123xyz","def456"]}', 'def456'],
    ['{"data":"{\\"token\\":\\"abc123xyz\\"}"}', 'abc123xyz'],
    ["{ apiKey: 'abc123xyz' }", 'abc123xyz'],
    ['grant=1&client_secret=abc123xyz&x=2', 'abc123xyz'],
    ['Set-Cookie: sid=abc123xyz; Path=/', 'abc123xyz'],
    ['Authorization: Basic YW5hOmFiYzEyMw==', 'YW5hOmFiYzEyMw'],
    ['X-Api-Key: abc123xyz', 'abc123xyz'],
    ['<password>abc123xyz</password>', 'abc123xyz'],
    ['<input type="hidden" name="csrf_token" value="abc123xyz">', 'abc123xyz'],
    ['<meta name="csrf-token" content="abc123xyz">', 'abc123xyz'],
    ['GET https://a.example/?token=abc123xyz failed', 'abc123xyz'],
    [`{"value":"${LIVE}"}`, LIVE],
    [`{"value":"${JWT}"}`, JWT],
    ['{"token":"abc123xyz', 'abc123xyz'],
  ])('%s', (text, secret) => {
    expect(redactSecretsInText(text)).not.toContain(secret)
    expect(redactSecretsInText(text)).toContain('[REDACTED]')
  })

  test.each([
    '{"total_tokens":512,"token_type":"bearer","expires_in":3600}',
    '{"items":[{"key":"color","code":"BR-12","name":"Cartão"}],"ok":true}',
    '{"passwordRequired":true,"secretary":"Ana","author":"Bia"}',
    'TypeError: x is undefined at https://site.example/app.js:10:5',
    'token: expired',
  ])('%s stays as it is', (text) => {
    expect(redactSecretsInText(text)).toBe(text)
  })

  test('JSON stays JSON', () => {
    const text = '{"token":"a","list":["b"],"secrets":["c","d"],"n":1,"pin":12}'

    expect(JSON.parse(redactSecretsInText(text))).toMatchObject({ list: ['b'], n: 1 })
  })

  test('a long response is read in little time', () => {
    const started = performance.now()

    redactSecretsInText('a'.repeat(2_000_000), 4000)
    redactSecretsInText('"token":"'.repeat(20_000), 4000)
    redactSecretsInText('<a b="'.repeat(20_000), 4000)
    redactSecretsInText('a.'.repeat(1_000_000))
    redactSecretsInText('"name":"a","value":'.repeat(50_000))
    expect(performance.now() - started).toBeLessThan(1500)
  })

  test('a page cannot hold the extension with a long address', () => {
    const started = performance.now()

    redactUrl('https://a/?'.repeat(100_000))
    redactUrl(`https://a/${'?a=http%3A%2F%2F'.repeat(60_000)}`)
    redactSecretsInText(`https://a/${'?a=http%3A%2F%2F'.repeat(3000)}`)
    expect(performance.now() - started).toBeLessThan(500)
  })

  test('addresses inside one another never bring a key out', () => {
    let url = 'https://a.example/?token=abc123'

    for (let i = 0; i < 6; i++) url = `https://a.example/?next=${encodeURIComponent(url)}`
    expect(redactUrl(url)).not.toContain('abc123')
  })
})
