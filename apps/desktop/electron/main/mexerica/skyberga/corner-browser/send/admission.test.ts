import assert from 'node:assert/strict'
import test from 'node:test'
import { messageEvidence } from './evidence.ts'
import { admitResponseCookie } from './response-cookies.ts'
import { approvedHeaders } from './transport.ts'

const site = new URL('https://example.org/contact')
const sample = {
  action: 'https://example.org/contact/send',
  label: 'Enviar',
  title: 'Mensagem',
  context: 'Contato',
  entries: [
    { name: 'to', label: 'Para', value: 'Destinatário fictício', kind: 'email' },
    {
      name: 'message',
      label: 'Mensagem',
      value: 'Olá!\nSegue uma mensagem de teste.',
      kind: 'textarea',
    },
    { name: 'csrf', label: '', value: 'form context', kind: 'hidden' },
  ],
}

test('only evidence from the selected form is offered as a message', () => {
  const item = messageEvidence(sample, site)

  assert.equal(item?.recipient, sample.entries[0]?.value)
  assert.equal(item?.message, sample.entries[1]?.value)
  assert.match(item?.body ?? '', /Ol%C3%A1%21%0D%0ASegue/u)
  assert.equal(messageEvidence({ ...sample, entries: sample.entries.slice(1) }, site), null)
  assert.equal(
    messageEvidence(
      {
        ...sample,
        entries: [
          ...sample.entries,
          { name: 'other', label: 'Outro texto', value: 'Valor não mostrado', kind: 'text' },
        ],
      },
      site,
    ),
    null,
  )
  assert.equal(
    messageEvidence({ ...sample, action: 'https://example.com/contact/send' }, site),
    null,
  )
  assert.equal(
    messageEvidence(
      {
        ...sample,
        entries: [
          ...sample.entries,
          { name: 'message[bcc]', label: '', value: 'Pessoa fictícia', kind: 'hidden' },
        ],
      },
      site,
    ),
    null,
  )
})

test('a send-shaped control is not evidence that a form sends a message', () => {
  for (const title of [
    'Dar acesso ao espaço',
    'Desativar o cadastro',
    'Redefinir chave da conta',
    'Aportar fondos al proyecto',
    'Dar acceso a la carpeta',
    'Eliminar mi perfil',
    'Donner accès au dossier',
    'Valider ce document',
    'Geld an eine andere Person überweisen',
    'Meinen Tarif beenden',
  ])
    assert.equal(messageEvidence({ ...sample, title }, site), null, title)
  assert.equal(
    messageEvidence({ ...sample, title: 'Mensagem', context: 'Convite ao grupo' }, site),
    null,
  )
  assert.equal(
    messageEvidence({ ...sample, title: 'Mensagem', action: 'https://example.org/cancelar' }, site),
    null,
  )
})

test('only a whole message title and a form without other hidden actions can be admitted', () => {
  for (const title of [
    'Mensagem: alterar perfil',
    'Reply to the team request',
    'Mensaje a todos los invitados',
  ])
    assert.equal(messageEvidence({ ...sample, title }, site), null)
  for (const path of ['/workspace/edit-member', '/compte/step', '/submit/pagamento'])
    assert.equal(messageEvidence({ ...sample, action: `${site.origin}${path}` }, site), null)
  for (const name of ['consent', 'audience_id', 'team', 'total']) {
    const entries = [...sample.entries, { name, label: '', value: 'fixture', kind: 'hidden' }]

    assert.equal(messageEvidence({ ...sample, entries }, site), null)
  }
  assert.ok(messageEvidence({ ...sample, title: 'Nova mensagem' }, site))
})

test('page context and decoded route cannot identify a different kind of action', () => {
  for (const context of ['Pedidos em aberto', 'Team memberships', 'Abrechnung: Konto'])
    assert.equal(messageEvidence({ ...sample, context }, site), null)
  for (const path of ['/team/removeMember', '/orders/new', '/contas/manage', '/actions/%70romote'])
    assert.equal(messageEvidence({ ...sample, action: `${site.origin}${path}` }, site), null)
})

test('only known form tokens and a submit value matching the visible action may stay undisplayed', () => {
  for (const name of ['_csrf', 'csrf_token', '__RequestVerificationToken', 'csrfmiddlewaretoken']) {
    const entries = [
      ...sample.entries.slice(0, 2),
      { name, label: '', value: 'fixture', kind: 'hidden' },
    ]

    assert.ok(messageEvidence({ ...sample, entries }, site))
  }
  for (const [name, value] of [
    ['submit', 'release'],
    ['permission', 'Enviar'],
    ['submit', 'Enviar\n'],
  ]) {
    const entries = [...sample.entries, { name, label: '', value, kind: 'submit' }]

    assert.equal(messageEvidence({ ...sample, entries }, site), null)
  }
  const entries = [
    ...sample.entries,
    { name: 'submit', label: '', value: 'Enviar', kind: 'submit' },
  ]

  assert.ok(messageEvidence({ ...sample, entries }, site))
})

test('only the admitted same-site request headers can be forwarded', () => {
  const post = {
    url: new URL(sample.action),
    body: Buffer.from('example=one'),
    headers: {
      origin: site.origin,
      referer: site.href,
      'sec-fetch-site': 'same-origin',
      'sec-fetch-dest': 'document',
      'sec-fetch-mode': 'navigate',
      'content-type': 'application/x-www-form-urlencoded',
      'user-agent': 'fixture',
      'x-other': 'not forwarded',
    },
  }

  assert.equal(approvedHeaders(post, site.origin)?.['user-agent'], 'fixture')
  assert.equal(approvedHeaders(post, site.origin)?.['x-other'], undefined)
  assert.equal(
    approvedHeaders(
      { ...post, headers: { ...post.headers, origin: 'https://example.com' } },
      site.origin,
    ),
    null,
  )
  assert.equal(
    approvedHeaders(
      { ...post, headers: { ...post.headers, authorization: 'fixture' } },
      site.origin,
    ),
    null,
  )
})

test('response cookies keep scope or fail closed, including deletion and partitioned cookies', () => {
  const time = 1000
  const hostOnly = admitResponseCookie(
    '__Host-example=one; Secure; HttpOnly; Path=/; SameSite=Lax',
    site,
    time,
  )
  const deletion = admitResponseCookie('example=; Secure; Max-Age=0', site, time)
  const boundary = new URL('https://co.uk/')

  assert.equal(hostOnly?.domain, undefined)
  assert.equal(hostOnly?.httpOnly, true)
  assert.equal(hostOnly?.sameSite, 'lax')
  assert.ok((deletion?.expirationDate ?? Infinity) < time)
  assert.equal(admitResponseCookie('example=one; Domain=example.com; Secure', site, time), null)
  assert.equal(admitResponseCookie('example=one; Domain=co.uk; Secure', boundary, time), null)
  assert.equal(admitResponseCookie('example=one; Secure; Partitioned', site, time), null)
  assert.equal(admitResponseCookie('__Secure-example=one; HttpOnly', site, time), null)
})
