// What a window told about itself when it was read (MEP-1818), and the longer look for what a
// short read left out.
import { isPress } from './cua-lock.ts'
import type { Action } from './cua-lock.ts'

export type SeenElement = {
  element_index?: number
  parent_index?: number | null
  frame?: { x: number; y: number; w: number; h: number }
  element_token?: string
  role?: string
  subrole?: string
  label?: string
  title?: string
  description?: string
  placeholder?: string
  value?: string
  is_password?: boolean
}
/** One window as the driver last described it to this session. */
export type SeenWindow = {
  elements: ReadonlyMap<string, SeenElement>
  /** Every element was listed, with no filter and no cut. */
  complete: boolean
  /** The app describes its window in a way that cannot prove which element has the keyboard. */
  noFocus: boolean
  /** The Mac driver never calls a list complete; here it was read with no filter and no cut. */
  uncut: boolean
}
/** Enough to list a whole spreadsheet window; a read stops at 250 when it does not say. */
export const WHOLE_WINDOW = 5000
/** A read stops after a second when it does not say, and a spreadsheet takes about that long. */
const WHOLE_WINDOW_MS = 10_000

export const WHOLE_READ = {
  include_screenshot: false,
  tree_format: 'elements',
  max_elements: WHOLE_WINDOW,
  timeout_ms: WHOLE_WINDOW_MS,
}

/** What a read of the window told; `whole` when it asked for every element. */
export function seenWindow(
  facts: Record<string, unknown>,
  whole: boolean,
  platform: NodeJS.Platform,
): SeenWindow {
  const elements = Array.isArray(facts.elements) ? (facts.elements as SeenElement[]) : []
  const reason = typeof facts.degraded_reason === 'string' ? facts.degraded_reason : ''
  const uncut =
    whole &&
    facts.truncated !== true &&
    (facts.total_element_count === undefined || facts.total_element_count === elements.length) &&
    !reason.startsWith('ax_window_unresolved')

  return {
    elements: new Map(
      elements.flatMap((element) =>
        element.element_token ? [[element.element_token, element] as const] : [],
      ),
    ),
    complete: uncut && facts.elements_complete !== false,
    noFocus: uncut && platform === 'win32' && reason.startsWith('msaa_fallback_partial'),
    uncut: uncut && platform === 'darwin',
  }
}

type Look = (tool: string, args: Record<string, unknown>) => Promise<{ isError?: boolean }>

export const coversWindow = (seen: SeenWindow | undefined) =>
  Boolean(seen?.complete || seen?.noFocus || seen?.uncut)

/** Whether the action leans on what the last read of its window left out. */
export function needsWholeWindow({ tool, token, args }: Action, seen: SeenWindow): boolean {
  const typed = args.text ?? args.value

  return (
    !coversWindow(seen) &&
    (isPress(tool) || token === undefined || (typeof typed === 'string' && typed.includes('\t')))
  )
}

/**
 * The window with everything it has. A read stops at 250 elements, or at the ones it searched,
 * and says nothing about the rest. The driver that only looks lists them all, so the elements
 * the conversation can already name stay good; the ones found here cannot be named.
 */
export async function wholeWindow(
  look: Look,
  { pid, window_id }: Action,
  seen: SeenWindow,
  platform: NodeJS.Platform,
): Promise<SeenWindow> {
  const result = await look('get_window_state', {
    pid,
    window_id,
    ...WHOLE_READ,
  })
  const facts = (result as { structuredContent?: Record<string, unknown> }).structuredContent

  if (
    result.isError ||
    !facts ||
    !Array.isArray(facts.elements) ||
    (facts.pid !== undefined && facts.pid !== pid) ||
    (facts.window_id !== undefined && facts.window_id !== window_id)
  )
    return seen
  const whole = seenWindow(facts, true, platform)

  if (seen.elements.size && !whole.elements.size) return seen
  const others = [...whole.elements].map(([token, part]) => [`look ${token}`, part] as const)

  return { ...whole, elements: new Map([...others, ...seen.elements]) }
}
