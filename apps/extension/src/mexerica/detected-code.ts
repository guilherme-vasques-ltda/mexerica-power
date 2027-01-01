import { detectCode, formatCode } from '../../../../packages/code-detect/src/detect'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import { saveSettings } from '../shared/storage'
import { createSwitchRow } from '../shared/switch-row'

import { cellTable, dataTree, newState } from './code-views/data-view'
import { codeView } from './code-views/views'

import type { ViewState } from './code-views/data-view'
import type { CodeView } from './code-views/views'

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

type BlockState = ViewState & { whole: boolean; visual: boolean }

// The panel draws the whole list again on every change, so what is open is kept here. Two blocks with the
// same code are told apart by their order.
const states = new Map<string, BlockState>()
const drawn = new Map<string, number>()

/** Called before the list is drawn again. */
export function startBlocks(): void {
  drawn.clear()
}

function stateOf(source: string): BlockState {
  const place = drawn.get(source) ?? 0
  const key = `${String(place)}\n${source}`
  const state = states.get(key) ?? { ...newState(), whole: false, visual: false }

  drawn.set(source, place + 1)
  states.set(key, state)

  return state
}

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

function preview(view: CodeView, source: string, state: ViewState, words: Words): Node {
  if (view.kind === 'text') return words(source)
  if (view.kind === 'data') return dataTree(view.node, 0, '', state)
  const [columns = [], ...rows] = view.rows

  return cellTable(columns, rows.length, (row, column) => rows[row]?.[column] ?? '', '', state)
}

function viewSwitch(state: BlockState, draw: () => void): HTMLElement {
  const group = document.createElement('div')
  const options = [false, true].map((visual) =>
    button('code-view', visual ? t('viewVisualize') : t('viewCode'), () => {
      state.visual = visual
      mark()
      draw()
    }),
  )
  const mark = () => {
    for (const [i, option] of options.entries())
      option.setAttribute('aria-pressed', String(state.visual === (i === 1)))
  }

  group.className = 'code-views'
  group.append(...options)
  mark()

  return group
}

type Words = (text: string) => Node

/**
 * A block of code with a copy button, and with "Code" and "Visualize" when seeing it helps. `words` draws
 * the text of a Markdown block. One written with a fence stays as its author wrote it.
 */
export function codeBlock(
  language: string,
  source: string,
  words: Words,
  isFence = false,
): HTMLElement {
  const shown = isFence ? source : formatCode(language, source)
  const start = isFence ? undefined : firstLines(shown)
  const state = stateOf(source)
  const view = codeView(language, source)
  const block = document.createElement('div')
  const head = document.createElement('div')
  const name = document.createElement('span')
  const body = document.createElement('div')
  const draw = () => {
    if (view && state.visual) {
      const seen = document.createElement('div')

      seen.className = 'code-seen'
      seen.append(preview(view, source, state, words))
      body.replaceChildren(seen)

      return
    }
    const pre = document.createElement('pre')
    const code = document.createElement('code')

    code.append(colored(start !== undefined && !state.whole ? start : shown))
    pre.append(code)
    body.replaceChildren(pre)
    if (start === undefined) return
    const toggle = button('code-toggle', state.whole ? t('showLess') : t('showAll'), () => {
      state.whole = !state.whole
      draw()
    })

    toggle.setAttribute('aria-expanded', String(state.whole))
    body.append(toggle)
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
  name.className = 'code-language'
  name.textContent = language.toUpperCase()
  copy.innerHTML = ICONS.copy
  copy.setAttribute('aria-label', t('copyCode'))
  head.append(name, ...(view ? [viewSwitch(state, draw)] : []), copy)
  block.append(head, body)
  draw()

  return block
}

/** A message with the code in it in blocks and its words drawn by `words`. Display only. */
export function withDetectedCode(text: string, words: Words, streaming = false): Node {
  const parts = enabled ? detectCode(text, streaming) : [{ text }]

  if (parts.length === 1 && 'text' in (parts[0] ?? {})) return words(text)
  const out = document.createDocumentFragment()
  let afterCode = false

  for (const part of parts) {
    if ('source' in part) out.append(codeBlock(part.language, part.source, words))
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
