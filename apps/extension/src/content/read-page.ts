// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type RawPageRead = {
  url: string
  title: string
  selection: string
  text: string
  viewport: { width: number; height: number; dpr: number }
}

/**
 * Self-contained page reader injected via chrome.scripting.executeScript({ func }).
 * Never reads form input values, password fields, or hidden elements.
 */
export function readCurrentPageInTab(): RawPageRead {
  const url = location.href
  const title = document.title || location.host
  const selection = (window.getSelection()?.toString() ?? '').trim().slice(0, 4000)

  const skipTags = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEMPLATE',
    'SVG',
    'CANVAS',
    'IFRAME',
    'INPUT',
    'TEXTAREA',
    'SELECT',
  ])

  const chunks: string[] = []
  let total = 0
  const maxChars = 30_000
  const root = document.querySelector('main, article, [role="main"]') ?? document.body

  if (root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let node: Node | null = walker.nextNode()

    while (node && total < maxChars) {
      const parent = node.parentElement

      if (parent && !skipTags.has(parent.tagName)) {
        const style = getComputedStyle(parent)

        if (style.display !== 'none' && style.visibility !== 'hidden') {
          const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim()

          if (text) {
            chunks.push(text)
            total += text.length + 1
          }
        }
      }
      node = walker.nextNode()
    }
  }

  return {
    url,
    title,
    selection,
    text: chunks.join('\n').slice(0, maxChars),
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: window.devicePixelRatio || 1,
    },
  }
}
