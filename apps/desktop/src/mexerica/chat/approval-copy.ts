// What the chat says about a tool call and its approval, in plain words (MEP-983): one line
// with what the Bot wants to do, and a card that quotes it.
import { t } from '../../i18n/index.ts'
import { connectorAction } from '../approvals/other-actions.ts'
import {
  isProgressLabel,
  mexericaToolLabel,
  ownToolAction,
  toolDisplayName,
} from '../tool-labels.ts'

const MAX_ACTION = 60

/**
 * The step title as the card quotes it, kept short; null when it only says a tool is in use, which
 * is no action to approve. Quoted as written, it reads right whatever its language and word form.
 */
export function approvalAction(label: string | null | undefined, max = MAX_ACTION): string | null {
  const text = label
    ?.replace(/\s+/gu, ' ')
    .trim()
    .replace(/(?<!\.)[.。।۔]$/u, '')

  if (!text || isProgressLabel(text)) return null

  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

/** What a computer action does, in plain words: its tool's name never shows. */
export function computerActionText(tool: string): string {
  switch (tool.replace(/^(?:chrome|mac)_/u, '')) {
    case 'open':
    case 'navigate':
      return t('Open a web page')
    case 'list_tabs':
      return t('See the open tabs')
    case 'read':
      return t('Read a web page|action')
    case 'click':
      return t('Click on the page')
    case 'type':
    case 'type_text':
      return t('Type text|action')
    case 'press_key':
      return t('Press a key')
    case 'scroll':
      return t('Scroll the page')
    case 'show':
      return t('Show a tab')
    case 'close':
      return t('Close a tab')
    default:
      return t('Control the screen')
  }
}

/** The title of a call in the Inbox or a Bot's chat: a tool's raw name becomes plain words. */
export function approvalTitle(title: string, input?: unknown): string {
  if (title === 'local_cua') {
    const tool = (input as { tool?: unknown } | null | undefined)?.tool

    return computerActionText(typeof tool === 'string' ? tool : '')
  }

  const label = /^[a-z]+(?:_[a-z\d]+)+$/u.test(title) ? mexericaToolLabel(title) : ''
  const ai = label !== t('Using a tool|tool') && label !== '' && isProgressLabel(label)

  // Its command stands below, and without one the name alone approves nothing.
  if (title === 'local_exec') return label

  // The catalog's own name says less than the connector's tool it calls.
  const called = title.endsWith('mcp_call') ? connectorAction(title, input) : null

  return (
    called ??
    ownToolAction(title) ??
    (ai ? label : connectorAction(title, input)) ??
    toolDisplayName(title)
  )
}

/** The same for a call known only by its tool's name. */
export function approvalToolTitle(toolName: string): string {
  const title = approvalTitle(toolName)

  return title === toolName ? mexericaToolLabel(toolName) : title
}

const COMPUTER_ACTION =
  /^(?:chrome_(?:open|list_tabs|read|click|type|press_key|scroll|navigate|show|close|stop)|mac_(?:type_text|press_key))$/u

/**
 * A computer action whose details the server withheld: only its tool's name is left. A Bot can write
 * the same input for another tool, so the caller also checks that the call is `local_cua`.
 */
export function isWithheldInput(input: unknown): boolean {
  return (
    typeof input === 'object' &&
    input !== null &&
    'tool' in input &&
    typeof input.tool === 'string' &&
    COMPUTER_ACTION.test(input.tool) &&
    'arguments' in input &&
    input.arguments === '[REDACTED]' &&
    Object.keys(input).every((key) => key === 'tool' || key === 'arguments')
  )
}

/** The call's input without the `label` it already shows as its line; undefined when nothing else is left. */
export function detailsInput(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !('label' in input))
    return input
  const { label: _label, ...rest } = input as Record<string, unknown>

  return Object.keys(rest).length ? rest : undefined
}
