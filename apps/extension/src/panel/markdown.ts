// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { codeView } from '../mexerica/code-views/views'
import { codeBlock } from '../mexerica/detected-code'

/**
 * Renders lightweight safe Markdown into a DOM Fragment (never injects raw HTML). A block with something to
 * see besides its code has the switch, unless it is inside the view of another.
 */
export function renderSafeMarkdown(text: string, inView = false): DocumentFragment {
  const frag = document.createDocumentFragment()
  const lines = text.split('\n')
  let inCode = false
  let codeLines: string[] = []
  let language = ''
  let listEl: HTMLUListElement | null = null

  const flushList = () => {
    if (listEl) {
      frag.appendChild(listEl)
      listEl = null
    }
  }

  for (const line of lines) {
    if (line.trimStart().startsWith('```')) {
      flushList()
      if (inCode && !inView && codeView(language, codeLines.join('\n'))) {
        frag.appendChild(
          codeBlock(
            language,
            codeLines.join('\n'),
            (inner) => renderSafeMarkdown(inner, true),
            true,
          ),
        )
        codeLines = []
        inCode = false
      } else if (inCode) {
        const pre = document.createElement('pre')
        const code = document.createElement('code')

        code.textContent = codeLines.join('\n')
        pre.appendChild(code)
        frag.appendChild(pre)
        codeLines = []
        inCode = false
      } else {
        inCode = true
        language = line.trim().slice(3).split(/\s/)[0]?.toLowerCase() ?? ''
      }
      continue
    }
    if (inCode) {
      codeLines.push(line)
      continue
    }

    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line)

    if (bullet) {
      if (!listEl) listEl = document.createElement('ul')
      const li = document.createElement('li')

      appendInline(li, bullet[1] ?? '')
      listEl.appendChild(li)
      continue
    }

    flushList()
    if (!line.trim()) continue
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)

    if (heading) {
      const el = document.createElement(`h${Math.min(4, (heading[1]?.length ?? 1) + 2)}`)

      appendInline(el, heading[2] ?? '')
      frag.appendChild(el)
      continue
    }
    const p = document.createElement('p')

    appendInline(p, line)
    frag.appendChild(p)
  }

  flushList()
  if (inCode && codeLines.length > 0) {
    const pre = document.createElement('pre')
    const code = document.createElement('code')

    code.textContent = codeLines.join('\n')
    pre.appendChild(code)
    frag.appendChild(pre)
  }

  return frag
}

const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g

function appendInline(container: HTMLElement, line: string): void {
  let cursor = 0

  for (const match of line.matchAll(INLINE_TOKEN_RE)) {
    const start = match.index ?? 0

    if (start > cursor) container.appendChild(document.createTextNode(line.slice(cursor, start)))
    const token = match[0]

    if (token.startsWith('**') && token.endsWith('**')) {
      const strong = document.createElement('strong')

      strong.textContent = token.slice(2, -2)
      container.appendChild(strong)
    } else if (token.startsWith('`') && token.endsWith('`')) {
      const code = document.createElement('code')

      code.textContent = token.slice(1, -1)
      container.appendChild(code)
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token)

      if (linkMatch) {
        const a = document.createElement('a')

        a.textContent = linkMatch[1] ?? token
        a.href = linkMatch[2] ?? '#'
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
        container.appendChild(a)
      } else {
        container.appendChild(document.createTextNode(token))
      }
    }
    cursor = start + token.length
  }
  if (cursor < line.length) container.appendChild(document.createTextNode(line.slice(cursor)))
}
