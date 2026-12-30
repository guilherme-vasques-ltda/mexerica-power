import { ObjectId } from 'mongodb'

import { escapeHtml, isEmailConfigured, sendEmail } from '@/lib/email'
import { supportAccount } from '@/lib/identity/password'
import { users } from '@/lib/identity/shared'

import { deletionRequests } from '../team-data/origin/account-teams'

import { askChange, takeChange } from './confirmations'
import { eligible, startChange, startPasswordReset } from './email-change'
import { protectedFrom } from './person-actions'
import { isRecordId } from './profiles'

import type { Asker } from './confirmations'
import type { Operation, OperationResult } from './operations'

const actions = ['password-code', 'change-email', 'message'] as const
const fail = (code: string): OperationResult => ({ status: 409, body: { error: { code } } })

export function contactPayload(body: Record<string, unknown>) {
  const action = actions.find((a) => a === body.action)
  if (!action || !isRecordId(body.id) || typeof body.email !== 'string') return null
  const email = body.email.trim().toLowerCase()
  if (!email || email.length > 254 || /[\r\n]/u.test(email)) return null
  const value = typeof body.value === 'string' ? body.value.trim() : ''
  if (action === 'password-code' && value) return null
  if (
    action === 'message' &&
    (!value || value.length > 3000 || value.includes(String.fromCharCode(0)))
  )
    return null
  if (
    action === 'change-email' &&
    (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u.test(value) ||
      value.length > 254 ||
      value.toLowerCase() === email)
  )
    return null
  const id = body.id.toLowerCase()
  return { id, email, action, value, content: JSON.stringify([id, email, action, value]) }
}

function contact(confirm: boolean): Operation {
  return {
    action: confirm ? 'people.contact-confirm' : 'people.contact-ask',
    capability: 'people.act',
    limit: 'search',
    run: async (input) => {
      const { body, now } = input
      const payload = contactPayload(body)
      if (!payload) return fail('invalid_contact')
      const { id, action, email, value, content } = payload
      const target = { kind: 'account' as const, id }
      const asker: Asker = {
        userId: input.decision.operator.userId,
        sessionId: input.decision.session.id,
        clientIp: input.clientIp,
      }
      if (confirm) {
        const verified = await takeChange(
          asker,
          { ticket: body.ticket, response: body.response, origin: input.origin },
          { actions: [action], content },
          now,
        )
        if (verified?.targetId !== id) return fail('not_confirmed')
      }
      const barred = await protectedFrom(asker.userId, id, now)
      if (barred) return { ...fail(barred), target }
      const identity =
        action === 'password-code' ? supportAccount : action === 'change-email' ? eligible : {}
      if (
        action !== 'message' &&
        (await deletionRequests().findOne({ _id: id }, { projection: { _id: 1 } }))
      )
        return { ...fail('unavailable_account'), target }
      const person = await users().findOne(
        { _id: new ObjectId(id), email, deletedAt: { $exists: false }, ...identity },
        {
          projection: { _id: 1, mexericaBlockedAt: 1, moderationSuspendedAt: 1 },
        },
      )
      if (!isEmailConfigured()) return { ...fail('delivery_failed'), target }
      if (
        !person ||
        (action !== 'message' && (person.mexericaBlockedAt || person.moderationSuspendedAt))
      )
        return { ...fail('unavailable_account'), target }
      if (!confirm) {
        const asked = await askChange(asker, { action, targetId: id, content }, now)
        return asked ? { body: asked, target } : fail('passkey_required')
      }
      const entry = { action: 'people.' + action, target }
      if (!(await input.record({ ...entry, outcome: 'allowed' })))
        return { status: 503, body: { error: { code: 'audit_unavailable' } }, target }
      try {
        if (action === 'password-code') await startPasswordReset(id, email, input.clientIp)
        if (
          action === 'change-email' &&
          !(await startChange(id, email, value.toLowerCase(), input.clientIp))
        ) {
          await input.record({ ...entry, outcome: 'failed' })
          return { ...fail('change_unavailable'), target }
        }
        if (action === 'message') {
          const text =
            value + '\n\nEquipe Mexerica · Nunca compartilhe senhas ou códigos de acesso.'
          await sendEmail({
            to: email,
            subject: 'Mensagem do suporte Mexerica',
            text,
            html: '<p>' + escapeHtml(text).replaceAll('\n', '<br>') + '</p>',
          })
        }
        return { body: { done: action }, target, changed: true }
      } catch {
        await input.record({ ...entry, outcome: 'failed' })
        return { ...fail('delivery_failed'), target }
      }
    },
  }
}

export const contactOperations = {
  'POST /v1/people/contact/ask': contact(false),
  'POST /v1/people/contact/confirm': contact(true),
}
