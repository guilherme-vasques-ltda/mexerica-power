import { expect, spyOn, test } from 'bun:test'

import { sanitizeMail } from './mail-sanitize'

import type { MailInput } from './mail-sanitize'

const project = (value: string, subject?: string) =>
  sanitizeMail({
    subject,
    fields: [{ kind: 'text', value }],
  }).values[0]

test.each([
  [
    'Código de verificação 481926, válido por 1200 segundos. Pedido 735104',
    'Código de verificação [código protegido], válido por 1200 segundos. Pedido 735104',
  ],
  [
    '481726 is your verification code. Use 51-27-68 to sign in. Keep order 689491.',
    '[código protegido] is your verification code. Use [código protegido] to sign in. Keep order 689491.',
  ],
  ['Código de acesso 01310100.', 'Código de acesso [código protegido].'],
  [
    'OTP: T6J42Q. Pedido 48721563, cupom OFR20, produto R4D21 e protocolo 415917.',
    'OTP: [código protegido]. Pedido 48721563, cupom OFR20, produto R4D21 e protocolo 415917.',
  ],
  [
    'Código de verificação 481926 e pedido 735104; protocolo 481926.',
    'Código de verificação [código protegido] e pedido 735104; protocolo [código protegido].',
  ],
  [
    'Código 481926. Ano 2026, CEP 01310100, fone +55 (11) 91234-5678.',
    'Código 481926. Ano 2026, CEP 01310100, fone +55 (11) 91234-5678.',
  ],
  ['Verification code: ID148192699 or 123456789.', 'Verification code: ID148192699 or 123456789.'],
  ['2 < 3 e 5 > 4', '2 < 3 e 5 > 4'],
])('projects local authentication context in %s', (value, expected) => {
  expect(project(value)).toBe(expected)
  expect(project(expected)).toBe(expected)
})

test('keeps commercial amounts and references in automated mail', () => {
  const value =
    'Fatura 481926 de R$ 1.234,56, vence 15/12/2026 às 14:30, CEP 01310-100, prazo 1440 minutos'

  for (const input of [
    { sender: 'Robô <no-reply@example.test>' },
    { headers: [{ name: 'List-Id', value: 'orders.example.test' }] },
    { headers: [{ name: 'Auto-Submitted', value: 'auto-generated' }] },
    { sender: 'notifications@example.test', subject: 'Descadastrar' },
  ]) {
    expect(sanitizeMail({ ...input, fields: [{ kind: 'text', value }] })).toMatchObject({
      automated: true,
      values: [value],
    })
  }
  expect(
    sanitizeMail({
      sender: 'notifications@example.test',
      headers: [{ name: 'Auto-Submitted', value: 'no' }],
      fields: [{ kind: 'text', value }],
    }).automated,
  ).toBe(false)
})

test('a human forward shares context across every representation and leaves inputs frozen', () => {
  const input: MailInput = Object.freeze({
    sender: 'Alice <alice@example.test>',
    subject: 'Fwd: 2FA',
    fields: Object.freeze([
      Object.freeze({
        kind: 'html',
        value:
          '<head><title>hidden</title></head><div hidden>canary-hidden</div><div aria-hidden="true">canary-aria</div><div style="visibility: hidden !important">canary-css</div><script>canary-script</script><style>.canary-style{}</style><table><tr><td><span>４８</span><!-- canary-comment --><span>&#49;9</span><span>\u200b26</span></td></tr></table>',
      }),
      Object.freeze({ kind: 'preview', value: 'Preview 48-19-26' }),
      Object.freeze({ kind: 'text', value: 'Segue o número 481926.' }),
    ]),
  })
  const expected = {
    automated: false,
    subject: 'Fwd: 2FA',
    values: [
      '[código protegido]',
      'Preview [código protegido]',
      'Segue o número [código protegido].',
    ],
  }

  expect(sanitizeMail(input)).toEqual(expected)
  expect(sanitizeMail(input)).toEqual(expected)
  expect(
    sanitizeMail({
      subject: expected.subject,
      fields: expected.values.map((value) => ({ kind: 'text', value })),
    }),
  ).toEqual(expected)
})

test('protects the subject and uses two weak signals to recognize a short-lived code', () => {
  expect(
    sanitizeMail({
      subject: 'Verificação: use 592481 para entrar',
      sender: 'notifications@example.test',
      fields: [
        {
          kind: 'text',
          value: 'Seu código 836145 vence em 5 minutos. Esta é uma mensagem automática.',
        },
      ],
    }),
  ).toEqual({
    automated: true,
    subject: 'Verificação: use [código protegido] para entrar',
    values: ['Seu código [código protegido] vence em 5 minutos. Esta é uma mensagem automática.'],
  })
})

test.each([
  [
    'https://loja.example/fatura?id=42&utm_source=x&parcela=2&ref=a%20b#itens',
    'https://loja.example/fatura?id=42&parcela=2&ref=a%20b#itens',
  ],
  [
    '(https://loja.example/pagar?UTM_Source=x&id=42&gClid=z&id=52&utm_source=q&code=AB12).',
    '(https://loja.example/pagar?id=42&id=52&code=AB12).',
  ],
  ['https://loja.example/verify?code=COMERCIAL', 'https://loja.example/verify?code=COMERCIAL'],
  ['https://loja.example/?', 'https://loja.example/?'],
  ['https://loja.example/?%75tm_source=abc#itens', 'https://loja.example/#itens'],
  ['https://loja.example/redefinir-senha/abc', '[link protegido]'],
  ['https://example.test/#route?access%255ftoken=abcdef', '[link protegido]'],
  ['https://example.test/oauth/callback?code=abcdef', '[link protegido]'],
  ['https://example.test/fatura?X-Amz-Signature=123&utm_source=x', '[link protegido]'],
  ['https://example.test/redirect?next=%252Freset-password%253Fv%253D1', '[link protegido]'],
  ['https://example.test/redirect?dest=aabb', '[link protegido]'],
  ['[Confirmar acesso](https://example.test/7e50)', '[Confirmar acesso]([link protegido])'],
  ['[ Confirmar acesso ](https://example.test/7e50)', '[ Confirmar acesso ]([link protegido])'],
  ['https://alice:pass@example.test/invoices', '[link protegido]'],
  [
    'https://example.test/pagar?code=AB12 e https://example.test/?token=secret',
    'https://example.test/pagar?code=AB12 e [link protegido]',
  ],
])('classifies and cleans %s', (value, expected) => {
  expect(project(value)).toBe(expected)
  expect(project(expected)).toBe(expected)
})

test('removes misleading visible URLs and strips HTML without joining block text', () => {
  const value =
    '<p>A&amp;B &#x1f34a; &#xD800; &#999999999;</p><svg><text>hidden</text></svg><form><input value="private">hidden</form><p><a href="https://example.test/?token=canary">https://example.test/?secret=canary</a></p><p><a href="https://shop.example/fatura?id=2&amp;utm_source=remove&amp;ref=a%20b">Fatura</a></p>'

  expect(sanitizeMail({ fields: [{ kind: 'html', value }] }).values).toEqual([
    'A&B 🍊 � �\n[link protegido]\nFatura https://shop.example/fatura?id=2&ref=a%20b',
  ])
  expect(sanitizeMail({ fields: [{ kind: 'html', value: '<div' }] }).values).toEqual([
    '[conteúdo omitido]',
  ])
})

test('masks known secret shapes outside URLs and uses the original mailbox guidance', () => {
  const value = 'Código de acesso 593182. Chave AKIAABCDEFGHIJKLMNOP'
  const result = project(value)

  expect(result?.includes('AKIAABCDEFGHIJKLMNOP')).toBe(false)
  expect(result).toContain('[código protegido]')
})

test('accepts a field of exactly 256 KiB UTF-8 and omits the next byte', () => {
  const value = 'á'.repeat(131_072)

  expect(project(value)).toBe(value)
  expect(project(`${value}x`)).toBe('[conteúdo omitido]')
})

test('bounds URLs by length and count per message', () => {
  const base = 'https://example.test/'
  const edge = base + 'x'.repeat(4096 - base.length)

  expect(project(edge)).toBe(edge)
  expect(project(`${edge}x`)).toBe('[link protegido]')
  expect(project(Array.from({ length: 257 }, () => base).join(' '))?.split(base)).toHaveLength(257)
})

test('protects repeated copies even when two codes sit side by side', () => {
  const input: MailInput = {
    fields: [
      { kind: 'text', value: 'OTP: 481926. Código de acesso 594831.' },
      { kind: 'preview', value: '481926 594831' },
      { kind: 'text', value: 'https://example.test/shop?ref=%34%38%31%39%32%36' },
    ],
  }

  expect(sanitizeMail(input).values).toEqual([
    'OTP: [código protegido]. Código de acesso [código protegido].',
    '[código protegido] [código protegido]',
    '[link protegido]',
  ])
})

test.each([
  ['https://loja.example/conta?next=%2Fbrowse%23auth%3Dsecret', '[link protegido]'],
  ['https://loja.example/confirmacao-de-acesso/opaque', '[link protegido]'],
  [
    'https://loja.example/shop?id=4&amp;UTM_SOURCE=a&amp;code=COMERCIAL',
    'https://loja.example/shop?id=4&code=COMERCIAL',
  ],
  [
    'https://loja.example/redirect?url=https%3A%2F%2Fshop.example%2Ffatura',
    'https://loja.example/redirect?url=https%3A%2F%2Fshop.example%2Ffatura',
  ],
  [
    'https://loja.example/invoice?code=AB129&ref=50%25',
    'https://loja.example/invoice?code=AB129&ref=50%25',
  ],
  ['https://loja.example/#/reset?sig=secret', '[link protegido]'],
])('classifies redirects, entities and fragments in %s', (value, expected) => {
  expect(project(value)).toBe(expected)
})

test('joins line-break-separated digits and ignores HTML-hidden CSS comments and controls', () => {
  const html =
    '<DIV Style="display:/**/none !important">781299</DIV><p>12<span>3</span><br>45<span>&#x36;</span></p><img height=1 src="https://example.test/collect"><p>Fatura de R$ 50.</p>'
  const value = sanitizeMail({ subject: '2FA', fields: [{ kind: 'html', value: html }] })

  expect(value.values).toEqual(['[código protegido]\nFatura de R$ 50.'])
})

test('projects large HTML and repeated links without requests or console output', () => {
  const request = spyOn(globalThis, 'fetch')
  const log = spyOn(console, 'log')
  const warn = spyOn(console, 'warn')
  const error = spyOn(console, 'error')
  const url = 'https://example.test/fatura?id=32&utm_source=x'
  const value = `${'<b></b>'.repeat(1_500)}<a href="${url}">Fatura</a>`.repeat(4)

  try {
    expect(sanitizeMail({ fields: [{ kind: 'html', value }] }).values).toEqual([
      Array.from({ length: 4 }, () => 'Fatura https://example.test/fatura?id=32').join(''),
    ])
    expect(request).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  } finally {
    request.mockRestore()
    log.mockRestore()
    warn.mockRestore()
    error.mockRestore()
  }
})

test('recognizes credential URLs split by invisible characters', () => {
  expect(project('Abra h\u200bttps://example.test/reset-password/private')).toBe(
    'Abra [link protegido]',
  )
  expect(
    sanitizeMail({
      fields: [
        {
          kind: 'html',
          value: '<p>Abra h<span>&#8203;</span>ttps://example.test/reset-password/private</p>',
        },
      ],
    }).values,
  ).toEqual(['Abra [link protegido]'])
})

test.each([
  ['Seu código: 481926', 'Seu código: [código protegido]'],
  [
    'Olá! Seu código é 481926. Expira em 10 minutos.',
    'Olá! Seu código é [código protegido]. Expira em 10 minutos.',
  ],
])('protects a code with a generic label from a human sender: %s', (value, expected) => {
  const result = sanitizeMail({
    sender: 'Alice <alice@empresa.test>',
    subject: 'Seu código de acesso',
    fields: [{ kind: 'text', value }],
  })

  expect(result.automated).toBe(false)
  expect(result.values).toEqual([expected])
})

test('uses access context in another representation without classifying a purchase as access', () => {
  const fields = [
    { kind: 'text', value: 'Segurança de login' },
    { kind: 'preview', value: 'Seu código: 481926' },
    { kind: 'text', value: 'Pedido: 638291' },
  ] as const

  expect(sanitizeMail({ fields }).values).toEqual([
    'Segurança de login',
    'Seu código: [código protegido]',
    'Pedido: 638291',
  ])
  expect(project('Seu código: 481926', 'Cupom de compra')).toBe('Seu código: 481926')
})

test.each([
  ['Your verification code is AB12CD', 'Your verification code is [código protegido]'],
  ['Seu código de verificação é AB12CD', 'Seu código de verificação é [código protegido]'],
  ['Your login code is X7K2P9', 'Your login code is [código protegido]'],
  ['AB12CD is your verification code', '[código protegido] is your verification code'],
  ['Your Slack confirmation code: 123-456', 'Your Slack confirmation code: [código protegido]'],
  ['Código de confirmação: 789-321', 'Código de confirmação: [código protegido]'],
  ['Sua senha temporária é: Xy7#kL9q', 'Sua senha temporária é: [código protegido]'],
  ['Temporary password: hunter2Z!', 'Temporary password: [código protegido]'],
  ['Temporary password: Ab12d.', 'Temporary password: [código protegido]'],
  ['One-time password: SoftFork$', 'One-time password: [código protegido]'],
])('protects the complete credential in %s', (value, expected) => {
  expect(project(value)).toBe(expected)
  expect(project(expected)).toBe(expected)
})

test('protects copies of a temporary password in other message fields', () => {
  expect(
    sanitizeMail({
      fields: [
        { kind: 'text', value: 'Senha temporária: Xy7#kL9q' },
        { kind: 'preview', value: 'Credencial Xy7#kL9q' },
      ],
    }).values,
  ).toEqual(['Senha temporária: [código protegido]', 'Credencial [código protegido]'])
})

test.each([
  [
    '<p>Seu c&oacute;digo de verifica&ccedil;&atilde;o &eacute; 551122</p>',
    'Seu código de verificação é [código protegido]',
  ],
  [
    '<p>&Aacute; &Oacute; &Ccedil; &Atilde; &auml; &oslash; &yuml; &ordm; &ordf; &euro; &reg; &copy;</p>',
    'Á Ó Ç Ã ä ø ÿ º ª € ® ©',
  ],
  [
    '<table><tr><td>Código de verificação</td><td>481926</td></tr></table>',
    'Código de verificação\n[código protegido]',
  ],
  ['<p>Verification code</p><h1>481926</h1>', 'Verification code\n[código protegido]'],
  [
    '<p>Verification code</p><p>Order summary</p><h1>638291</h1>',
    'Verification code\nOrder summary\n638291',
  ],
])('projects text across HTML entities and blocks: %s', (value, expected) => {
  expect(sanitizeMail({ fields: [{ kind: 'html', value }] }).values).toEqual([expected])
})

const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiJzeW50aGV0aWMifQ', 'c2lnbmF0dXJl'].join('.')

test.each([
  `https://app.example.com/auth/magic?t=${jwt}`,
  'https://app.example.com/login/Mqr7FNbnTpc55eeN',
  'https://app.example.com/session/Q2lP0+mxaXxFgS7Z==',
  `https://app.example.com/view#route/v/${jwt}`,
])('protects token-shaped destinations: %s', (url) => {
  expect(project(url)).toBe('[link protegido]')
})

test.each([
  'https://app.example.com/view#76de14a30bcf9e512685ab97',
  'https://app.example.com/view?ref=76de14a30bcf9e512685ab97',
  'https://app.example.com/view/abRDMc7980xFuDiQH16ZtNqW',
])('generic token entropy applies in access context: %s', (url) => {
  expect(project(url)).toBe(url)
  expect(project(url, 'Verify your email')).toBe('[link protegido]')
})

test('recognizes a generic token on a verify route and before stripping tracking', () => {
  const token = '76de14a30bcf9e512685ab97'
  const article = 'https://news.example.com/articles'

  expect(project(`https://app.example.com/verify/${token}`)).toBe('[link protegido]')
  expect(project(`${article}?utm_source=${token}`, 'Código de acesso')).toBe('[link protegido]')
  expect(project(`${article}?utm_source=${token}`)).toBe(article)
})

test.each([
  ['Verify your email', 'Verify email address', `https://app.example.com/e/c/${jwt}`],
  ['Sign in to your account', 'Sign in', 'https://app.example.com/session/YXk0R0x6KzBHYWhW'],
  ['Verifique sua conta', 'Confirmar', 'https://app.example.com/e/c/r7Dk2M8s'],
  ['Verify your email', 'Verify email', 'https://app.example.com/e/c/r7Dk2M8s'],
])('an access message protects the opaque destination of %s / %s', (subject, label, url) => {
  const result = sanitizeMail({
    subject,
    fields: [
      { kind: 'html', value: `<a href="${url}">${label}</a>` },
      { kind: 'text', value: `[${label}](${url})` },
    ],
  })

  expect(result.values).toEqual([`${label} [link protegido]`, `[${label}]([link protegido])`])
})

test('a short login label needs corroboration when the destination is opaque', () => {
  const url = 'https://app.example.com/e/c/r7Dk2M8s'

  expect(project(`[Sign in](${url})`, 'August newsletter')).toBe(`[Sign in](${url})`)
  expect(project('[Sign in](https://app.example.com/login)', 'Verify your email')).toBe(
    '[Sign in](https://app.example.com/login)',
  )
})

test('protects a URL containing a bare query token', () => {
  expect(project(`https://app.example.com/view?${jwt}`)).toBe('[link protegido]')
})

test('protects a verification code across a pair of HTML cells without a table wrapper', () => {
  expect(
    sanitizeMail({
      fields: [{ kind: 'html', value: '<td>Código de verificação</td><td>481926</td>' }],
    }).values,
  ).toEqual(['Código de verificação\n[código protegido]'])
})

// Coverage boundary for verification codes. A dedicated password label can still
// protect a password made only of letters.
test.each(['QRTZPF', '123456789'])('keeps unsupported verification code shape %s', (code) => {
  const value = `Verification code: ${code}`

  expect(project(value)).toBe(value)
})

test('an access link identified by its label is protected in unlabeled copies', () => {
  const url = 'https://app.example.com/e/c/r7Dk2M8s'

  expect(
    sanitizeMail({
      subject: 'Verify your email',
      fields: [
        { kind: 'text', value: `[Verify email](${url}?utm_source=email)` },
        { kind: 'url', value: url },
      ],
    }).values,
  ).toEqual(['[Verify email]([link protegido])', '[link protegido]'])
})

test('keeps OAuth path context when the authorization code is in a bare fragment', () => {
  expect(project('https://app.example.com/oauth/callback#code=ab123')).toBe('[link protegido]')
  expect(project('https://app.example.com/pagamento#code=ab123')).toBe(
    'https://app.example.com/pagamento#code=ab123',
  )
})

test.each([
  ['Digite 4819 26 no app', 'Digite [código protegido] no app'],
  ['Use 481926.', 'Use [código protegido].'],
  ['Use 481926 to continue.', 'Use [código protegido] to continue.'],
  ['Enter 481926 in the app', 'Enter [código protegido] in the app'],
  ['Hi Ana, here it is: 481926', 'Hi Ana, here it is: [código protegido]'],
  [
    'Olá Ana, aqui está: 481926. Não compartilhe.',
    'Olá Ana, aqui está: [código protegido]. Não compartilhe.',
  ],
])('an access subject protects an unlabeled OTP in %s', (value, expected) => {
  expect(project(value, 'Código de acesso Nubank')).toBe(expected)
})

test('an access subject preserves reservation spans and qualified commercial numbers', () => {
  const value =
    'Preço R$ 1.234,56, vence 15/12/2026 às 14:30. CEP 01310-100. Ligue (11) 3456-7890. Pedido n. 735104; fatura #734107. Aguarde 1200 segundos.'

  expect(project(value, 'Código de acesso Nubank')).toBe(value)
})

test.each([
  'Nunca compartilhe sua senha temporária com ninguém. Fale com a gente em 2 dias.',
  'A senha temporária expira em 1 hora.',
  'Temporary password: will be sent separately. You will receive it soon.',
  'Temporary password: lowercase is an example. The word lowercase is left intact.',
  'Temporary password: separate. The word separate is left intact.',
  'Temporary password — We7#bN4q',
  'Temporary password is strong enough. Strong words can be useful.',
])('preserves ordinary words following a temporary password label: %s', (value) => {
  expect(project(value)).toBe(value)
})

test('checks the original case of a temporary password and only propagates the exact token', () => {
  expect(
    sanitizeMail({
      fields: [
        { kind: 'text', value: 'Temporary password is: BlueRiver' },
        { kind: 'preview', value: 'Copy BlueRiver, keep blueriver.' },
      ],
    }).values,
  ).toEqual([
    'Temporary password is: [código protegido]',
    'Copy [código protegido], keep blueriver.',
  ])
})

test.each([
  'https://news.example.com/2026/12/15/brazil-economy-grows-faster-than-expected',
  'https://docs.google.com/document/d/1bQsR626DvM5aUHNPNOL8QW29WsJ3KcdGSvzcH6p5J50/edit',
])('preserves public URLs with slug or document ID: %s', (url) => {
  expect(project(url)).toBe(url)
})

test('preserves public slugs alongside an access message and its redirect', () => {
  const url = 'https://news.example.com/2026/12/15/brazil-economy-grows-faster-than-expected'
  const redirect = `https://news.example.com/redirect?url=${encodeURIComponent(url)}`

  expect(project(url, 'Código de acesso')).toBe(url)
  expect(project(redirect, 'Código de acesso')).toBe(redirect)
})

test('known JWT shapes still protect a public-path URL in ordinary mail', () => {
  expect(project(`https://news.example.com/articles?ref=${jwt}`)).toBe('[link protegido]')
})

// A generic code from an automated sender needs access context or short validity.
test('preserves a generic automated code when both access context and short validity are absent', () => {
  const value = 'Your code: 481926'

  expect(
    sanitizeMail({
      sender: 'no-reply@example.test',
      fields: [{ kind: 'text', value }],
    }).values,
  ).toEqual([value])
})
