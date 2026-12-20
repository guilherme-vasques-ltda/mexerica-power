// The owner's review of one new Gmail message before it is sent (MEP-805). Pure:
// no database and no HTTP. It decides what a proposal and a decision may contain,
// builds the message the server will send, and fingerprints both, so the stored
// proposal, the person's edit and the bytes sent can be compared exactly.
import { z } from 'zod'

import { digestOf } from './canonical-json'
import { readStrictJsonObject } from './strict-json'

export { canonicalJson, digestOf } from './canonical-json'

/** The only action this review covers; only the server maps it to a provider tool. */
export const GMAIL_SEND_KIND = 'gmail.send.v1'

export const LIMITS = {
  subjectCodePoints: 200,
  subjectBytes: 800,
  bodyBytes: 16 * 1024,
  addressBytes: 254,
  decisionBytes: 64 * 1024,
} as const

export type MailContent = { to: string; subject: string; body: string }
export type MailField = 'recipient_email' | 'subject' | 'body' | 'edit'
export type FieldProblem =
  'empty' | 'too_long' | 'forbidden_character' | 'invalid_address' | 'unchanged'

export type Checked<T> =
  { ok: true; value: T } | { ok: false; field: MailField; problem: FieldProblem }

const utf8Length = (text: string) => Buffer.byteLength(text, 'utf8')

function codePoints(text: string): number {
  let count = 0

  // A for-of over a string walks code points, so a surrogate pair counts once.
  for (const _ of text) count += 1

  return count
}
// A lone surrogate is a code point of its own under the u flag; a valid pair is not.
const LONE_SURROGATE = /\p{Cs}/u
// C0 controls (CR, LF and tab among them), DEL, C1 controls and the Unicode line and paragraph separators.
// eslint-disable-next-line no-control-regex
const HEADER_FORBIDDEN = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u
// The body keeps tab and LF; CR only as part of CRLF, which becomes LF.
// eslint-disable-next-line no-control-regex
const BODY_FORBIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u

const fail = (field: MailField, problem: FieldProblem) => ({ ok: false, field, problem }) as const

export function checkSubject(value: string): Checked<string> {
  if (HEADER_FORBIDDEN.test(value) || LONE_SURROGATE.test(value)) {
    return fail('subject', 'forbidden_character')
  }
  if (!value.trim()) return fail('subject', 'empty')
  if (codePoints(value) > LIMITS.subjectCodePoints || utf8Length(value) > LIMITS.subjectBytes) {
    return fail('subject', 'too_long')
  }

  return { ok: true, value }
}

export function checkBody(value: string): Checked<string> {
  if (/\r(?!\n)/u.test(value)) return fail('body', 'forbidden_character')
  const text = value.replaceAll('\r\n', '\n')

  if (BODY_FORBIDDEN.test(text) || LONE_SURROGATE.test(text)) {
    return fail('body', 'forbidden_character')
  }
  if (!text.trim()) return fail('body', 'empty')
  if (utf8Length(text) > LIMITS.bodyBytes) return fail('body', 'too_long')

  return { ok: true, value: text }
}

const LOCAL_PART = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/u
const DOMAIN_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u

/** One plain ASCII address: no list, display name, quoting, comment or space. */
export function checkRecipient(value: string): Checked<string> {
  if (HEADER_FORBIDDEN.test(value) || LONE_SURROGATE.test(value)) {
    return fail('recipient_email', 'forbidden_character')
  }
  if (!value) return fail('recipient_email', 'empty')
  if (utf8Length(value) > LIMITS.addressBytes) return fail('recipient_email', 'too_long')
  const at = value.indexOf('@')
  const local = value.slice(0, at)
  const labels = value.slice(at + 1).split('.')

  if (
    at < 1 ||
    value.includes('@', at + 1) ||
    local.length > 64 ||
    !LOCAL_PART.test(local) ||
    labels.length < 2 ||
    !labels.every((label) => DOMAIN_LABEL.test(label))
  ) {
    return fail('recipient_email', 'invalid_address')
  }

  return { ok: true, value }
}

/** Every field of a message, the body normalized; the first problem found wins. */
export function checkMail(mail: MailContent): Checked<MailContent> {
  const to = checkRecipient(mail.to)

  if (!to.ok) return to
  const subject = checkSubject(mail.subject)

  if (!subject.ok) return subject
  const body = checkBody(mail.body)

  if (!body.ok) return body

  return { ok: true, value: { to: to.value, subject: subject.value, body: body.value } }
}

const revision = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9._:-]+$/u)
const decisionSchema = z.discriminatedUnion('decision', [
  z.object({ revision, decision: z.literal('reject') }).strict(),
  z.object({ revision, decision: z.literal('allow') }).strict(),
  z
    .object({
      revision,
      decision: z.literal('edit_allow'),
      edit: z.object({ subject: z.string(), body: z.string() }).strict(),
    })
    .strict(),
])

export type ReviewDecision =
  | { revision: string; decision: 'reject' }
  | { revision: string; decision: 'allow' }
  | { revision: string; decision: 'edit_allow'; edit: { subject: string; body: string } }

export type DecisionRead =
  | { ok: true; decision: ReviewDecision }
  | { ok: false; status: 400; code: 'invalid_request' }
  | { ok: false; status: 413; code: 'payload_too_large' }

/** A decision from the raw request bytes, read before any lenient parser can drop a duplicate. */
export function readDecision(body: Uint8Array): DecisionRead {
  const read = readStrictJsonObject(body, { maxBytes: LIMITS.decisionBytes, maxDepth: 2 })

  if (!read.ok) {
    return read.reason === 'too_large'
      ? { ok: false, status: 413, code: 'payload_too_large' }
      : { ok: false, status: 400, code: 'invalid_request' }
  }
  const parsed = decisionSchema.safeParse(read.value)

  if (!parsed.success) return { ok: false, status: 400, code: 'invalid_request' }
  const data = parsed.data

  // Built field by field: nothing the client sent is kept as an object.
  if (data.decision === 'edit_allow') {
    return {
      ok: true,
      decision: {
        revision: data.revision,
        decision: 'edit_allow',
        edit: { subject: data.edit.subject, body: data.edit.body },
      },
    }
  }

  return { ok: true, decision: { revision: data.revision, decision: data.decision } }
}

export type Applied =
  | { ok: true; mail: MailContent }
  | { ok: false; status: 422; code: 'invalid_field'; field: MailField; problem: FieldProblem }

const invalid = (field: MailField, problem: FieldProblem): Applied => ({
  ok: false,
  status: 422,
  code: 'invalid_field',
  field,
  problem,
})

function ownText(value: object, key: string): string | null {
  const descriptor = Object.getOwnPropertyDescriptor(value, key)

  return descriptor && 'value' in descriptor && typeof descriptor.value === 'string'
    ? descriptor.value
    : null
}

/**
 * The message an approval sends: the stored original, checked again, or the
 * original with only its subject and body replaced. The recipient always comes
 * from the original; nothing else from the decision is read.
 */
export function applyDecision(
  stored: MailContent,
  decision: Exclude<ReviewDecision, { decision: 'reject' }>,
): Applied {
  const original = checkMail(stored)

  if (!original.ok) return invalid(original.field, original.problem)
  if (decision.decision === 'allow') return { ok: true, mail: { ...original.value } }
  // Typed as plain data, but checked as if it were not: only own data properties count.
  const edit: unknown = decision.edit

  if (
    typeof edit !== 'object' ||
    edit === null ||
    Object.getPrototypeOf(edit) !== Object.prototype
  ) {
    return invalid('edit', 'empty')
  }
  const subjectText = ownText(edit, 'subject')
  const bodyText = ownText(edit, 'body')

  if (subjectText === null || bodyText === null) return invalid('edit', 'empty')
  const subject = checkSubject(subjectText)

  if (!subject.ok) return invalid(subject.field, subject.problem)
  const body = checkBody(bodyText)

  if (!body.ok) return invalid(body.field, body.problem)
  if (subject.value === original.value.subject && body.value === original.value.body) {
    return invalid('edit', 'unchanged')
  }

  return { ok: true, mail: { to: original.value.to, subject: subject.value, body: body.value } }
}

/** The proposal shown to the owner: its id, the state it was checked against, its deadline and content. */
export const revisionOf = (args: {
  approvalId: string
  snapshotHash: string
  expiresAt: Date
  proposalDigest: string
}) =>
  `${GMAIL_SEND_KIND}:${digestOf([
    GMAIL_SEND_KIND,
    'revision',
    args.approvalId,
    args.snapshotHash,
    args.expiresAt.toISOString(),
    args.proposalDigest,
  ])}`

export type SendTarget = {
  connectedAccountId: string
  composioUserId: string
  /** The tool version checked at proposal time; never `latest`. */
  version: string
  /** The tool declares `is_html`, so plain text is asked for explicitly. */
  plainTextFlag: boolean
}

/** The provider request, serialized once: these are the bytes fingerprinted and the bytes sent. */
export function executionBody(target: SendTarget, mail: MailContent): string {
  return JSON.stringify({
    connected_account_id: target.connectedAccountId,
    user_id: target.composioUserId,
    arguments: {
      recipient_email: mail.to,
      subject: mail.subject,
      body: mail.body,
      ...(target.plainTextFlag ? { is_html: false } : {}),
    },
    version: target.version,
  })
}

export const finalDigestOf = (args: {
  revision: string
  snapshotHash: string
  executionBody: string
}) => digestOf([GMAIL_SEND_KIND, 'final', args.revision, args.snapshotHash, args.executionBody])
