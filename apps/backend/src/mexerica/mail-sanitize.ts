import { AppError } from '@/lib/errors'

import { MailBudget, OMITTED, ORIGINAL_MAIL, mailRecord } from './mail-budget'
import { encodedMail } from './mail-mime'
import { projectMailData } from './mail-result'
import { mailSelection, resultLooksLikeMail } from './mail-source'
import { projectMailText } from './mail-text'

import type { MailSource } from './mail-source'
import type { MailInput, MailProjection } from './mail-text'

export type { MailSource, MailInput, MailProjection }

export type MailEnvelope = {
  readonly successful?: boolean
  readonly data?: unknown
  readonly error?: unknown
}

const DISPATCH_FAILED = 'Não foi possível obter o resultado do provedor de e-mail.'
const INDETERMINATE = 'O provedor de e-mail não confirmou o resultado da operação.'
const CONTENT_UNAVAILABLE = `O conteúdo de e-mail está indisponível. ${ORIGINAL_MAIL}`
const WARNING = 'O provedor de e-mail retornou um aviso sobre a operação.'

export function sanitizeMail(input: MailInput): MailProjection {
  const budget = new MailBudget()

  try {
    const headers = (input.headers ?? []).flatMap(({ name, value }) => {
      budget.visit(0)
      const bounded = budget.text(value)

      if (bounded === undefined && name.toLowerCase() === 'subject') throw new Error(OMITTED)

      return bounded === undefined ? [] : [{ name, value: bounded }]
    })
    const subjects = [
      input.subject ?? '',
      ...headers
        .filter((header) => header.name.toLowerCase() === 'subject')
        .map((header) => header.value),
    ]

    if (subjects.some(encodedMail)) throw new Error(OMITTED)
    const fields = [
      ...subjects.map((value) => ({ kind: 'text' as const, value })),
      ...input.fields,
    ].map((field) => {
      budget.visit(0)

      return { kind: field.kind, value: budget.text(field.value) ?? OMITTED }
    })
    const sender = budget.text(input.sender ?? '') ?? ''

    if (
      fields.length > 2 &&
      fields.some((field) => field.kind !== 'url' && field.value === OMITTED)
    ) {
      throw new Error(OMITTED)
    }
    const { automated, values } = projectMailText(
      fields,
      new Set(subjects.keys()),
      sender,
      headers,
      budget,
    )

    return { automated, subject: values[0]!, values: values.slice(subjects.length) }
  } catch {
    return { automated: false, subject: OMITTED, values: input.fields.map(() => OMITTED) }
  }
}

export function sanitizeMailResult(source: MailSource, result: MailEnvelope): MailEnvelope {
  const selection = mailSelection(source)

  if (
    selection === 'other' ||
    (selection === 'inspect' && !resultLooksLikeMail(source.action, result.data))
  )
    return result
  if (result?.successful === false) return { successful: false, data: null, error: DISPATCH_FAILED }
  if (result?.successful !== true)
    throw new AppError(502, 'composio_outcome_unknown', INDETERMINATE)

  try {
    const projected = projectMailData(source, result.data, new MailBudget())

    return {
      successful: true,
      data: projected.data,
      error: projected.embedded ? CONTENT_UNAVAILABLE : result.error == null ? null : WARNING,
    }
  } catch {
    return { successful: true, data: null, error: CONTENT_UNAVAILABLE }
  }
}

export function mailDispatchError(source: MailSource, error: unknown): unknown {
  if (mailSelection(source) !== 'mail') return error
  if (!(error instanceof AppError))
    return new AppError(502, 'composio_request_failed', DISPATCH_FAILED)
  if (error.code !== 'composio_request_failed' && error.code !== 'composio_rate_limited')
    return error
  const status = mailRecord(error.details) ? error.details.upstreamStatus : undefined

  return new AppError(
    error.status,
    error.code,
    DISPATCH_FAILED,
    typeof status === 'number' && Number.isFinite(status) ? { upstreamStatus: status } : undefined,
  )
}
