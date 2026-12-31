import { detectCode, formatCode } from '../../../../packages/code-detect/src/detect'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import { saveSettings } from '../shared/storage'
import { createSwitchRow } from '../shared/switch-row'

const FOLDED_LINES = 10
const FOLDED_CHARS = 900
const COLORED_CHARS = 60_000
const COPIED_MS = 1500
// Comments, texts (a JSON name is a text before a colon), numbers and common words.
const TOKEN =
  /(\/\/.*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->)|("(?:[^"\\\n]|\\.)*"(?=\s*:))|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\b(\d[\d.]*)\b|\b(true|false|null|const|let|var|function|return|import|export|from|class|def|if|else|for|while|select|where|insert|into|values|update|set|create|table|join|on|and|or|order|group|by|limit)\b/gi
const TOKEN_CLASSES = ['comment', 'name', 'text', 'number', 'word']

let enabled = true

export function setDetectCode(on: boolean): void {
  enabled = on
}

// The panel draws the whole list again on every change, so what is open is kept here.
const open = new Set<string>()

function coloredLine(code: string): HTMLElement {
  const out = document.createElement('span')
  const indent = /^ */.exec(code)?.[0].length ?? 0
  let at = 0

  // A line that wraps goes on under its own indentation.
  out.className = 'code-line'
  out.setAttribute(
    'style',
    `padding-inline-start: ${String(indent)}ch; text-indent: -${String(indent)}ch`,
  )
  for (const match of code.matchAll(TOKEN)) {
    const kind = TOKEN_CLASSES[match.slice(1).findIndex((group) => group !== undefined)]
    const span = document.createElement('span')

    out.append(code.slice(at, match.index))
    span.className = `code-${kind ?? 'text'}`
    span.textContent = match[0]
    out.append(span)
    at = match.index + match[0].length
  }
  out.append(code.slice(at))

  return out
}

function colored(code: string): Node {
  if (code.length > COLORED_CHARS) return document.createTextNode(code)
  const out = document.createDocumentFragment()

  for (const line of code.split(/(?<=\n)/)) out.append(coloredLine(line))

  return out
}

function firstLines(code: string): string | undefined {
  const lines = code.split('\n')

  if (lines.length <= FOLDED_LINES + 2 && code.length <= FOLDED_CHARS * 1.5) return undefined

  return lines.slice(0, FOLDED_LINES).join('\n').slice(0, FOLDED_CHARS)
}

function button(className: string, label: string, onClick: () => void): HTMLButtonElement {
  const el = document.createElement('button')

  el.type = 'button'
  el.className = className
  el.textContent = label
  el.addEventListener('click', onClick)

  return el
}

function codeBlock(language: string, source: string): HTMLElement {
  const shown = formatCode(language, source)
  const start = firstLines(shown)
  const block = document.createElement('div')
  const head = document.createElement('div')
  const name = document.createElement('span')
  const pre = document.createElement('pre')
  const code = document.createElement('code')
  const draw = () => {
    code.replaceChildren(colored(start !== undefined && !open.has(source) ? start : shown))
  }
  const copy = button('code-copy', '', () => {
    void navigator.clipboard.writeText(shown).then(
      () => {
        copy.innerHTML = ICONS.check
        copy.setAttribute('aria-label', t('codeCopied'))
        setTimeout(() => {
          copy.innerHTML = ICONS.copy
          copy.setAttribute('aria-label', t('copyCode'))
        }, COPIED_MS)
      },
      () => {},
    )
  })

  block.className = 'code-block'
  head.className = 'code-head'
  name.textContent = language.toUpperCase()
  copy.innerHTML = ICONS.copy
  copy.setAttribute('aria-label', t('copyCode'))
  head.append(name, copy)
  pre.append(code)
  block.append(head, pre)
  draw()
  if (start !== undefined) {
    const toggle = button('code-toggle', open.has(source) ? t('showLess') : t('showAll'), () => {
      if (!open.delete(source)) open.add(source)
      toggle.textContent = open.has(source) ? t('showLess') : t('showAll')
      toggle.setAttribute('aria-expanded', String(open.has(source)))
      draw()
    })

    toggle.setAttribute('aria-expanded', String(open.has(source)))
    block.append(toggle)
  }

  return block
}

/** A message with the code in it in blocks and its words drawn by `words`. Display only. */
export function withDetectedCode(
  text: string,
  words: (text: string) => Node,
  streaming = false,
): Node {
  const parts = enabled ? detectCode(text, streaming) : [{ text }]

  if (parts.length === 1 && 'text' in (parts[0] ?? {})) return words(text)
  const out = document.createDocumentFragment()
  let afterCode = false

  for (const part of parts) {
    if ('source' in part) out.append(codeBlock(part.language, part.source))
    else {
      // The comma or period right after a block would sit alone on the next line.
      const rest = afterCode ? part.text.replace(/^[.,;:]+(?=\s|$)/, '') : part.text

      if (rest.trim()) out.append(words(rest.trim()))
    }
    afterCode = 'source' in part
  }

  return out
}

export function detectCodeRow(current: boolean, onSaved: () => void): HTMLElement {
  const { row, input } = createSwitchRow(t('detectCodeLabel'), t('detectCodeDesc'), current)

  input.addEventListener('change', async () => {
    const on = input.checked

    try {
      await saveSettings({ detectCode: on })
    } catch {
      input.checked = !on

      return
    }
    onSaved()
  })

  return row
}
