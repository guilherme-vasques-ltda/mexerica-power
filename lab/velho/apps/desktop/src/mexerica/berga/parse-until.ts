import { isRaw, list, optional, strings, text } from './parse-raw.ts'
import { CHECK_STATES, UNTIL_ENDS } from './step-types.ts'

import type { Raw } from './parse-raw.ts'
import type { BergaAttempt, BergaUntil } from './step-types.ts'

const PULL_URL = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)\/?$/

/** "acme/site#12", from the only kind of address the server accepts. */
export function pullName(url: string): string | undefined {
  const [, repository, number] = PULL_URL.exec(url) ?? []

  return repository && number ? `${repository}#${number}` : undefined
}

const amount = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined

function parseCheck(value: unknown): BergaAttempt['check'] {
  if (!isRaw(value)) return
  const state = CHECK_STATES.find((entry) => entry === value.state)

  return state && { state, failed: strings(value.failed) }
}

function parseAttempt(raw: Raw): BergaAttempt {
  const costUsd = amount(raw.costUsd)
  const check = parseCheck(raw.check)

  return optional(
    {
      startedAt: text(raw.startedAt) ?? '',
      ...(costUsd === undefined ? {} : { costUsd }),
      ...(check ? { check } : {}),
    },
    raw,
    ['summary'],
  )
}

export function parseUntil(value: unknown): BergaUntil | undefined {
  if (!isRaw(value)) return
  const pullRequest = text(value.pullRequest)
  const attempt = amount(value.attempt)
  const maxAttempts = amount(value.maxAttempts)
  const maxCostUsd = amount(value.maxCostUsd)

  if (
    !pullRequest ||
    !pullName(pullRequest) ||
    attempt === undefined ||
    maxAttempts === undefined ||
    maxCostUsd === undefined
  )
    return
  const costUsd = amount(value.costUsd)
  const end = UNTIL_ENDS.find((entry) => entry === value.end)

  return optional(
    {
      pullRequest,
      attempt,
      maxAttempts,
      maxCostUsd,
      ...(costUsd === undefined ? {} : { costUsd }),
      ...(value.phase === 'verifying' ? { verifying: true } : {}),
      ...(end ? { end } : {}),
      ...(value.stopUnconfirmed === true ? { stopUnconfirmed: true } : {}),
      attempts: list(value.attempts).map(parseAttempt),
    },
    value,
    ['deadlineAt'],
  )
}
