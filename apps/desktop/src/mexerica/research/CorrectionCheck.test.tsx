import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { CorrectionRequest } from './correction-contract'

const dom = new Window({ url: 'https://mexerica.example.test' })
const original = 'The deadline for returns is 30 days.'
const corrected = 'The deadline for returns is 15 days.'
const url = 'https://shop.example.test/returns'
const captured: CorrectionRequest[] = []
const copied: string[] = []
const first = {
  checkedAt: '2026-12-21T12:00:00.000Z',
  calls: 1,
  excerpt: corrected,
  status: 'contradiction',
}
let advertised = true

Object.assign(dom, {
  api: {
    mexericaResearch: async (op: { kind: string; request: CorrectionRequest }) => {
      if (op.kind === 'offer')
        return {
          research: {
            services: ['exa'],
            callsPerTurn: 2,
            callsPerDay: 8,
            correctionCheck: advertised,
          },
        }
      if (op.kind === 'state')
        return { active: 'exa', keys: [], bots: { exa: ['agent'], firecrawl: [] } }
      captured.push(op.request)

      return {
        state: 'ready',
        service: 'exa',
        url,
        first,
        ...(op.request.correction && { second: { ...first, status: 'supported' } }),
      }
    },
  },
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, value })
}
dom.localStorage.setItem('nuphos.locale', 'en')
Object.defineProperty(dom.navigator.clipboard, 'writeText', {
  value: async (text: string) => {
    copied.push(text)
  },
})

const { createRoot } = await import('react-dom/client')
const { CorrectionCheck } = await import('./CorrectionCheck')
const { queryClient } = await import('../../lib/query/client')

let root: ReturnType<typeof createRoot>
const box = document.createElement('div')

document.body.append(box)

async function settled(work: () => void) {
  await act(async () => {
    work()
    await new Promise((resolve) => setTimeout(resolve, 75))
  })
}

async function show() {
  root = createRoot(box)
  await settled(() =>
    root.render(
      <CorrectionCheck
        userId="owner"
        teamId="team"
        document={{ id: 'doc', version: 2, sequence: 3 }}
        agents={[{ id: 'agent', name: 'Support Agent' }]}
        selection={original}
      />,
    ),
  )
  await settled(() => {})
}

async function click(label: string) {
  const button = [...document.querySelectorAll('button')].find((one) => one.textContent === label)

  assert.ok(button && !button.disabled, label)
  await settled(() => button.click())
}

async function type(selector: string, text: string) {
  const input = document.querySelector<HTMLInputElement>(selector)

  assert.ok(input, selector)
  await settled(() => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  captured.length = 0
  copied.length = 0
})

test('the person checks both statements against one URL and explicitly copies the correction', async () => {
  await show()
  await click('Check statement')
  await type('input[type=url]', url)
  await click('Read source')
  assert.match(document.body.textContent!, /30 → 15/u)
  assert.equal(captured.length, 1)
  assert.deepEqual(copied, [])

  await type('input', corrected)
  await click('Check correction')
  assert.match(document.body.textContent!, /Supported by the source/u)
  assert.equal(captured.length, 2)
  assert.equal(captured[1]?.attempt, captured[0]?.attempt)
  assert.equal(captured[1]?.sourceUrl, url)
  assert.deepEqual(copied, [])
  await click('Copy correction')
  assert.deepEqual(copied, [corrected])
})

test('a previous server does not show the action', async () => {
  advertised = false
  await show()
  assert.doesNotMatch(box.textContent!, /Check statement/u)
})
