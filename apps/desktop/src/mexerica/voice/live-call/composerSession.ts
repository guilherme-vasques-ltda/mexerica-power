/** Put beside a composer: the conversation it writes in. */
export const COMPOSER_MARK = 'data-mexerica-live-call'

/**
 * The conversation of the composer holding `editor`: the nearest one marked around it. Runs on every
 * render of the composer, so it reads only the children on the way up: a selector would go through
 * the whole conversation.
 */
export function composerSession(editor: HTMLElement | null): string | null {
  for (let el = editor?.parentElement; el; el = el.parentElement)
    for (const child of el.children)
      if (child.hasAttribute(COMPOSER_MARK)) return child.getAttribute(COMPOSER_MARK) || null

  return null
}
