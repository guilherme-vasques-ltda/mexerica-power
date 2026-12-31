// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const BODY = '[data-conclusion-text]'
const OMIT = 'a, pre, code, table, img, svg, button, input, [hidden], [data-quote-ignore]'
const KNOWN_KEY = /(?:sk-|gh[pousr]_|xox[baprs]-)[\w-]{12,}/iu

export const CONCLUSION_LIMIT = 800

/** Only a single visible prose part can seed an image. Never read the raw reply or its metadata. */
export function conclusionSelection(range: Range): boolean {
  const element = (node: Node) => (node instanceof Element ? node : node.parentElement)
  const start = element(range.startContainer)
  const end = element(range.endContainer)
  const body = start?.closest(BODY)

  if (!body || body !== end?.closest(BODY) || body.closest(OMIT)) return false

  return !Array.from(body.querySelectorAll(OMIT)).some((node) => range.intersectsNode(node))
}

/** These patterns are a second check. The person still reviews the whole image. */
export const hasPrivateDetail = (text: string) =>
  text.includes('://') || text.includes('@') || KNOWN_KEY.test(text)
