// What an approval asks, in the words its card shows. A request that says nothing about itself is
// one nobody can decide, so its card offers no Approve.
import { t } from '../../i18n/index.ts'
import { approvalAction, approvalTitle } from '../chat/approval-copy.ts'

/** The request as a card holds it, from the runtime or from the server's own record. */
export type AskedRequest = { title?: string; description?: string; input?: unknown }

export type WhatItAsks = {
  /** What would be done, whole, as the tool or the server titles it; null when neither says. */
  action: string | null
  /** What the Bot says it is for. It never stands in for a title that names the tool. */
  said?: string
  /** The exact command, which is always in sight. */
  command?: string
  /** Any other input. */
  details?: unknown
  /** Its input came cut: nobody approves what they cannot see whole. */
  cut?: true
}

/** The server's own name for a call it could not name. */
const NAMELESS = /^OpenAB tool(?: request)?$/u
/** A tool that says nothing without its input. */
const BARE =
  /^(?:bash|shell|terminal|execute|exec|read|write|edit|glob|grep|local_(?:exec|terminal|upload|download|browser)|tool)$/iu
/** Where the server cuts a long input (`SHOWN_INPUT_CHARS`). */
const CUT_AT = 8000

/** A title that alone does not tell what would be done. */
export const isNameless = (title: string | null | undefined) => {
  const text = title?.trim() ?? ''

  return NAMELESS.test(text) || BARE.test(text)
}

const isCut = (input: unknown) =>
  typeof input === 'string' && input.length > CUT_AT && input.endsWith('…')

const hasInput = (input: unknown) =>
  input !== undefined &&
  input !== null &&
  input !== '' &&
  !(typeof input === 'object' && Object.keys(input).length === 0)

/** The command apart from the rest of its input, such as where it runs. */
function split(input: unknown): { command?: string; details?: unknown } {
  const command = (input as { command?: unknown } | null | undefined)?.command

  if (typeof command !== 'string' || !command.trim())
    return hasInput(input) ? { details: input } : {}
  const { command: _command, description: _said, ...rest } = input as Record<string, unknown>

  return { command: command.trim(), ...(hasInput(rest) && { details: rest }) }
}

const whole = (text: string | undefined) => approvalAction(text, Infinity) ?? undefined

export function whatItAsks({ title = '', description, input }: AskedRequest): WhatItAsks {
  const { command, details } = split(input)
  const given = title.trim()
  // An agent often titles a command with the command itself, which is shown whole below.
  const echo = command !== undefined && given.replaceAll('`', '').trim() === command
  const generic = NAMELESS.test(given) || echo || (command !== undefined && BARE.test(given))
  const named = given && !generic ? whole(approvalTitle(given, input)) : undefined
  const said = whole(description)
  const action = named ?? (command ? (said ?? t('Run a command')) : null)

  return {
    action,
    ...(said && said !== action && { said }),
    ...(command && { command }),
    ...(details !== undefined && { details }),
    ...(isCut(input) && { cut: true as const }),
  }
}

/** Whether a person can tell what they would be allowing. */
export const saysWhatItAsks = ({ action, command, details, cut }: WhatItAsks) =>
  !cut &&
  ((action !== null && !isNameless(action)) || command !== undefined || details !== undefined)

/**
 * What the one-line label of a step leaves out: the name of the tool, when the line is the Bot's own
 * words, and the rest of a title too long for it.
 */
export function askedInFull(
  part: { toolName: string; input?: unknown; approval?: { title?: string } },
  label: string,
): string[] {
  const only = part.input as { title?: unknown } | null | undefined
  const title =
    typeof only?.title === 'string' && Object.keys(only).length === 1 ? only.title.trim() : ''

  if (title) return title === label ? [] : [title]
  const name = part.approval?.title ?? part.toolName
  const tool = isNameless(name) ? null : approvalAction(approvalTitle(name, part.input), Infinity)

  return tool && tool !== label ? [`${t('Tool')}: ${tool}`] : []
}
