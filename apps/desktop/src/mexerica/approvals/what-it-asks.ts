// What an approval asks, in the words its card shows. A request that says nothing about itself is
// one nobody can decide, so its card offers no Approve.
import { t } from '../../i18n/index.ts'
import { approvalAction, approvalTitle } from '../chat/approval-copy.ts'

/** The request as a card holds it, from the runtime or from the server's own record. */
export type AskedRequest = { title?: string; description?: string; input?: unknown }

export type WhatItAsks = {
  /** One line with what would be done; null when the request does not say. */
  action: string | null
  /** The exact command, which is always in sight. */
  command?: string
  /** Any other input, behind "Details". */
  details?: unknown
}

/** The server's own name for a call it could not name. */
const NAMELESS = /^OpenAB tool(?: request)?$/u

export const isNameless = (title: string | null | undefined) => NAMELESS.test(title?.trim() ?? '')

function commandOf(input: unknown): string | undefined {
  const command = (input as { command?: unknown } | null | undefined)?.command

  return typeof command === 'string' && command.trim() ? command.trim() : undefined
}

const hasInput = (input: unknown) =>
  input !== undefined &&
  input !== null &&
  input !== '' &&
  !(typeof input === 'object' && Object.keys(input).length === 0)

export function whatItAsks({ title = '', description, input }: AskedRequest): WhatItAsks {
  const command = commandOf(input)
  const named = title.trim() && !isNameless(title) ? approvalTitle(title, input) : ''
  const said = approvalAction(description)

  if (command) {
    // An agent often titles a command with the command itself, which is shown whole below.
    const own = named.replaceAll('`', '').trim() === command ? null : approvalAction(named)

    return { action: said ?? own ?? t('Run a command'), command }
  }

  return {
    action: said ?? approvalAction(named),
    ...(hasInput(input) && { details: input }),
  }
}

/** Whether a person can tell what they would be allowing. */
export const saysWhatItAsks = ({ action, command, details }: WhatItAsks) =>
  action !== null || command !== undefined || details !== undefined
