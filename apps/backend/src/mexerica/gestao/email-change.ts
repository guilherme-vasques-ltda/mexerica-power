import { createHash } from 'node:crypto'

import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { recordCompletion } from './audit'
import { protectedFrom } from './person-actions'

import { config } from '@/config'
import { withTransaction } from '@/lib/db'
import { consumeEmailOtp, discardScopedEmailOtp, requestEmailOtp } from '@/lib/email-otp'
import { resetFromSupport, signOutEverywhere } from '@/lib/identity/password'
import { users } from '@/lib/identity/shared'
import { normalizeInviteeEmail } from '@/lib/team-invitations'
import { assertEmailNotDisposable } from '@/mexerica/disposable-email'
import { deletionRequests } from '@/mexerica/team-data/origin/account-teams'
import { teamInvitations } from '@/models'

// Both codes belong to this account and this exact pair of addresses.
// Neither works at sign-in, nor can the operator finish the change.
const scope = (id: string, from: string, to: string) =>
  `email-change:${createHash('sha256')
    .update(JSON.stringify([id, from, to]))
    .digest('hex')}`

export const eligible = {
  deletedAt: { $exists: false },
  mexericaBlockedAt: { $exists: false },
  moderationSuspendedAt: { $exists: false },
  googleID: { $exists: false },
  appleID: { $exists: false },
  oidcID: { $exists: false },
}

// This check is repeated after a code is issued: a live grant can have been
// added or account erasure started while its holder had the form open.
export async function barredFromRecovery(id: string) {
  return Boolean(
    (await protectedFrom('', id, new Date())) ||
    (await deletionRequests().findOne({ _id: id }, { projection: { _id: 1 } })),
  )
}

export async function startChange(id: string, from: string, to: string, clientIp?: string) {
  assertEmailNotDisposable(to)
  const base = config.agent.publicBackendUrl ?? config.auth.publicBaseUrl

  if (
    !base?.startsWith('https://') ||
    from === to ||
    !(await users().findOne(
      { _id: new ObjectId(id), email: from, ...eligible },
      { projection: { _id: 1 } },
    )) ||
    (await users().findOne({ email: to }, { projection: { _id: 1 } }))
  )
    return false
  const url = new URL('/auth/email-change', base)
  const expiresAt = new Date(Date.now() + 600000)
  const change = scope(id, from, to)
  let sentFirst = false

  try {
    for (const address of [from, to]) {
      await requestEmailOtp(
        address,
        clientIp,
        {},
        {
          id: change,
          expiresAt,
          message: (code) => ({
            subject: 'Mexerica · Confirme a troca de e-mail',
            text: `Pedido de troca para ${to}. Se você solicitou a troca, abra ${url.href} e informe os códigos dos dois endereços. Código deste endereço: ${code}. Válido por 10 minutos. Nunca envie o código ao suporte. Se não pediu, ignore esta mensagem.`,
          }),
        },
      )
      sentFirst = true
    }
  } catch (error) {
    if (sentFirst) await discardScopedEmailOtp(from, change)
    throw error
  }

  return true
}

export async function startPasswordReset(id: string, email: string, ip?: string) {
  const base = config.agent.publicBackendUrl ?? config.auth.publicBaseUrl

  if (!base?.startsWith('https://')) throw new Error('Missing public backend URL')
  const url = new URL('/auth/email-change/password', base)

  await requestEmailOtp(
    email,
    ip,
    {},
    {
      id: `support-password:${id}`,
      expiresAt: new Date(Date.now() + 600000),
      message: (code) => ({
        subject: 'Mexerica · Redefinição de senha',
        text: `Se pediu uma nova senha, abra ${url.href} e digite o código ${code} em até 10 minutos. Só você deve escolher a senha. Nunca informe o código ao suporte. Se não pediu, ignore a mensagem.`,
      }),
    },
  )
}

export const emailChange = new Hono()
emailChange.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header(
    'Content-Security-Policy',
    "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  )
  await next()
})
emailChange.get('/password', (c) =>
  c.html(`<!doctype html><html lang="pt-BR"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Redefinir senha · Mexerica</title><main><h1>Redefinir senha</h1>
  <form method="post">
  <p><label>E-mail <input required type="email" name="email" autocomplete="username"></label></p>
  <p><label>Código recebido <input required name="code" inputmode="numeric" autocomplete="one-time-code"></label></p>
  <p><label>Senha nova (12 a 128 caracteres) <input required minlength="12" maxlength="128" type="password" name="password" autocomplete="new-password"></label></p>
  <button>Salvar senha e encerrar sessões</button></form></main></html>`),
)

emailChange.post('/password', async (c) => {
  if (c.req.header('sec-fetch-site') !== 'same-origin')
    return c.text('Abra a página do e-mail.', 400)
  try {
    await resetFromSupport(await c.req.parseBody(), barredFromRecovery, (id, session) =>
      recordCompletion('people.password-changed', id, session),
    )

    return c.text('Senha alterada. Entre novamente com a nova senha.')
  } catch {
    return c.text('Confira os dados e a validade do código. Se necessário, peça outro código.', 400)
  }
})
emailChange.get('/', (c) => {
  return c.html(`<!doctype html><html lang="pt-BR"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Troca de e-mail · Mexerica</title><main><h1>Confirmar troca de e-mail</h1>
    <p>Use os códigos enviados pela Mexerica. Ao confirmar, você precisará entrar novamente.</p>
    <form method="post" autocomplete="off">
    <p><label>E-mail atual <input required type="email" name="from"></label></p>
    <p><label>Código do e-mail atual <input required inputmode="numeric" name="oldCode"></label></p>
    <p><label>Novo e-mail <input required type="email" name="to"></label></p>
    <p><label>Código do novo e-mail <input required inputmode="numeric" name="newCode"></label></p>
    <button>Confirmar troca</button></form></main></html>`)
})

emailChange.post('/', async (c) => {
  c.header('Cache-Control', 'no-store')
  const failed = () =>
    c.text(
      'Não foi possível confirmar. Se já informou os dois códigos, peça novos códigos para ambos os endereços.',
      400,
    )

  if (c.req.header('sec-fetch-site') !== 'same-origin') return failed()
  const body = await c.req.parseBody().catch(() => null)

  if (!body) return failed()
  const value = (key: string) =>
    typeof body[key] === 'string' ? body[key].trim().toLowerCase() : ''
  const from = value('from')
  const to = value('to')

  if (
    !from ||
    !to ||
    from === to ||
    from.length > 254 ||
    to.length > 254 ||
    !/^\d{6}$/u.test(value('oldCode')) ||
    !/^\d{6}$/u.test(value('newCode'))
  )
    return failed()
  const person = await users().findOne({ email: from, ...eligible }, { projection: { _id: 1 } })

  if (!person) return failed()
  const id = person._id.toHexString()

  try {
    if (await barredFromRecovery(id)) return failed()
    await consumeEmailOtp(from, value('oldCode'), scope(id, from, to))
    await consumeEmailOtp(to, value('newCode'), scope(id, from, to))
    await withTransaction(async (session) => {
      const result = await users().updateOne(
        { _id: person._id, email: from, ...eligible },
        {
          $set: {
            email: to,
            updatedAt: new Date(),
            sessionsInvalidBefore: Math.floor(Date.now() / 1000),
          },
        },
        { session },
      )

      if (!result.modifiedCount) throw new Error('The account changed meanwhile')
      // Erasing the account looks for invitations by its current address only.
      await teamInvitations().deleteMany({ inviteeEmail: normalizeInviteeEmail(from) }, { session })
      await recordCompletion('people.email-changed', id, session)
    })
  } catch {
    return failed()
  }
  await signOutEverywhere(id)

  return c.text('E-mail atualizado. Entre novamente com o novo endereço.')
})
