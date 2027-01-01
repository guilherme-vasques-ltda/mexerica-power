// What an approval asks, in the words its card shows. A request that names neither a tool nor a
// command is one nobody can decide, whatever the Bot says about it, so its card offers no Approve.
import { t } from '../../i18n/index.ts'
import { approvalAction, approvalTitle } from '../chat/approval-copy.ts'
import { paymentAction } from '../payment-card/payment.ts'
import { paymentField } from '../payment-card/payment-field.ts'

import { askedFiles, filesAction } from './file-changes.ts'
import { runtimeAction } from './other-actions.ts'

import type { AskedChange } from '../../../../../packages/file-changes/src/title.ts'
import type { Payment } from '../payment-card/payment-field.ts'

/** The request as a card holds it, from the runtime or from the server's own record. */
export type AskedRequest = {
  title?: string
  description?: string
  input?: unknown
  payment?: unknown
}

export type WhatItAsks = {
  /** What would be done, whole, as the tool or the server titles it; null when neither says. */
  action: string | null
  /** What the Bot says it is for. It never stands in for a title that names the tool. */
  said?: string
  /** The exact command, which is always in sight. */
  command?: string
  /** The files it would change and what changes in them. */
  changes?: AskedChange[]
  /** Any other input. */
  details?: unknown
  /** What it pays, as the server read it: the card then says only this. */
  payment?: Payment
  /** What the service receives for it, which the card folds. */
  sent?: unknown
  /** The tool's name says nothing without its input. */
  bare?: true
  /** Its input came cut: nobody approves what they cannot see whole. */
  cut?: true
}

/** The server's own name for a call it could not name. */
const NAMELESS = /^(?:OpenAB tool(?: request)?|tool)$/iu
/** A tool that says nothing without its input. */
const BARE =
  /^(?:bash|shell|terminal|execute|exec|read|write|edit|glob|grep|local_(?:exec|terminal|upload|download|browser))$/iu
/** Where the server cuts a long input (`SHOWN_INPUT_CHARS`). */
const CUT_AT = 8000

export const isNameless = (title: string | null | undefined) => {
  const text = title?.trim() ?? ''

  return text === '' || NAMELESS.test(text)
}

const isBare = (title: string) => BARE.test(title.trim())

const isCut = (input: unknown) =>
  typeof input === 'string' && input.length > CUT_AT && input.endsWith('…')

const hasInput = (input: unknown) =>
  input !== undefined &&
  input !== null &&
  input !== '' &&
  !(typeof input === 'object' && Object.keys(input).length === 0)

/** What a Bot writes about a call, which is no proof of what the call does. */
const WORDS = new Set(['description', 'label', 'title'])
/** Whether the input holds anything beside those words. */
const hasData = (input: unknown) =>
  hasInput(input) &&
  (typeof input !== 'object' || Object.keys(input ?? {}).some((key) => !WORDS.has(key)))

/** The command apart from the rest of its input, such as where it runs. */
function split(input: unknown): { command?: string; details?: unknown } {
  const command = (input as { command?: unknown } | null | undefined)?.command

  if (typeof command !== 'string' || !command.trim())
    return hasInput(input) ? { details: input } : {}
  const { command: _command, ...rest } = input as Record<string, unknown>

  return { command: command.trim(), ...(hasInput(rest) && { details: rest }) }
}

const whole = (text: string | undefined) => approvalAction(text, Infinity) ?? undefined

/** The input without the words the card already says, each of them whole. */
function unsaid(input: unknown, said: readonly (string | undefined)[]): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    return hasInput(input) ? input : undefined
  const left = Object.entries(input).filter(([key, value]) => {
    const text = WORDS.has(key) && typeof value === 'string' ? whole(value) : undefined

    return text === undefined || !said.some((shown) => whole(shown) === text)
  })

  return left.length > 0 ? Object.fromEntries(left) : undefined
}

/** A call in the person's language, by what the AI, Mexerica or a connector titles it. */
const actionOf = (title: string, input: unknown) =>
  runtimeAction(title, input) ?? approvalTitle(title, input)

export function whatItAsks({
  title = '',
  description,
  input,
  payment: paid,
}: AskedRequest): WhatItAsks {
  const { payment } = paymentField(paid)

  if (payment)
    return {
      action: paymentAction(payment),
      payment,
      ...(hasInput(input) && { sent: input }),
      ...(isCut(input) && { cut: true as const }),
    }
  const changes = askedFiles(title, input)

  if (changes) return { action: filesAction(changes), changes }
  const { command, details } = split(input)
  const given = title.trim()
  // An agent often titles a command with the command itself, which is shown whole below.
  const echo =
    command !== undefined &&
    given
      .replaceAll('`', '')
      .replace(/^Execute /u, '')
      .trim() === command
  const generic = isNameless(given) || echo || (command !== undefined && isBare(given))
  const named = !generic ? whole(actionOf(given, input)) : undefined
  const said = whole(description)
  const action = named ?? (command ? (said ?? t('Run a command')) : null)
  const shown = command ? unsaid(details, [said, named]) : details

  return {
    action,
    ...(said && said !== action && { said }),
    ...(command && { command }),
    ...(shown !== undefined && { details: shown }),
    ...(isBare(given) && { bare: true as const }),
    ...(isCut(input) && { cut: true as const }),
  }
}

/** Whether a person can tell what they would be allowing. */
export const saysWhatItAsks = ({ action, command, changes, details, bare, cut }: WhatItAsks) =>
  !cut &&
  (changes !== undefined ||
    command !== undefined ||
    (action !== null && (!bare || hasData(details))))

type Step = {
  toolCallId: string
  toolName: string
  input?: unknown
  approval?: { id?: string; title?: string }
}

const squash = (text: string) => text.replaceAll('`', '').replace(/\s+/gu, ' ').trim()
/** Whether `text` is `whole` or its cut beginning. */
const starts = (whole: string, text: string) =>
  squash(whole).startsWith(squash(text).replace(/(?:…|\.{3})$/u, ''))

/** Whether the server itself asks: the wait of its own cards is the call. */
const isOwnCard = ({ toolCallId, approval }: Step) =>
  approval?.id?.replace(/^openab:/u, '') === toolCallId

/** Whether the input's title is the server's own line, not one a Bot wrote. */
const isServerLine = (step: Step, title: string) =>
  // An older server sends no title.
  step.approval?.title === undefined ? isOwnCard(step) : step.approval.title.trim() === title

/**
 * What the card of a step in a conversation says beside its one-line label, which may be the Bot's
 * own words: the name of the tool or a title too long for the label, the exact command, and every
 * other field of the input the card does not say yet. `rest` is what is left beside the server's own
 * line, which says it all, so it stays folded. `question` stands on the card in place of the label.
 * `known` is false when none of it says what would be done.
 */
export function stepAsks(
  step: Step,
  label: string,
  question?: string | null,
): {
  line?: string
  command?: string
  changes?: AskedChange[]
  input?: unknown
  rest?: unknown
  action: string
  known: boolean
} {
  const { toolName, input, approval } = step
  const changes = askedFiles(approval?.title ?? toolName, input)

  if (changes) return { changes, action: filesAction(changes), known: true }
  const fields = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const { command, details } = split(input)
  const title =
    typeof fields.title === 'string' && (isOwnCard(step) || Object.keys(fields).length === 1)
      ? fields.title.trim()
      : undefined

  if (title && isServerLine(step, title) && !isNameless(title) && !isBare(title)) {
    const rest = unsaid(input, [title])

    return {
      ...(title !== label && { line: title }),
      ...(rest !== undefined && { rest }),
      action: label,
      known: true,
    }
  }
  const given = approval?.title ?? toolName
  const echo = command !== undefined && starts(command, given)
  const old = approval !== undefined && approval.title === undefined
  // An older server sends no title, and its name for the step may be what the Bot said.
  const words =
    approval?.title === undefined &&
    ['description', 'label', 'title']
      .map((key) => fields[key])
      .some((text) => typeof text === 'string' && starts(text, given))
  const bare = isBare(given)
  const generic = isNameless(given) || echo || words || (bare && command !== undefined)
  const named = generic ? undefined : whole(actionOf(given, input))
  const isTool = named !== undefined && (named !== given || /^[\w.-]+$/u.test(given))
  const data = hasData(input)
  const left = unsaid(command ? details : input, question ? [question] : [label, named])
  const own = runtimeAction(label, input) ?? label
  // A label that only says some tool is in use gives way to what the tool does.
  const action = named !== undefined && whole(own) === undefined ? named : own

  return {
    ...(named !== undefined &&
      named !== action && { line: isTool ? `${t('Tool')}: ${named}` : named }),
    ...(command && { command }),
    ...(left !== undefined && { input: left }),
    action: command && starts(command, label) ? t('Run a command') : action,
    known:
      !isCut(input) &&
      (command !== undefined || (named === undefined ? old && data : !bare || data)),
  }
}
