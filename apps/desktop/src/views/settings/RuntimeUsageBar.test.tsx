// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { RuntimeQuota } from '../../types/runtime'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { RuntimeUsageBar, RuntimeUsageRows, QuotaBar } = await import('./RuntimeUsageBar')
const { createRoot } = await import('react-dom/client')
const { renderToStaticMarkup } = await import('react-dom/server')

const soon = () => new Date(Date.now() + 2 * 3_600_000 + 60_000).toISOString()
const quota = (usedPercent: number): RuntimeQuota => ({
  runtimeId: 'rt-1',
  provider: 'claude-code',
  fetchedAt: '2026-11-19T10:00:00Z',
  available: true,
  windows: [{ id: 'five_hour', label: '5-hour', hours: 5, usedPercent, resetsAt: soon() }],
})
/** The width and model the backend sends with a window of this label. */
const fields = (label: string) => {
  const parts = label.split(' · ')
  let hours = parts.includes('5-hour') ? 5 : undefined

  if (parts.includes('Weekly')) hours = 168
  const scope = parts.find((part) => part !== 'Weekly' && part !== '5-hour')

  return hours ? { hours, scope } : {}
}

const windows = (...used: [string, string, number][]): RuntimeQuota => ({
  ...quota(0),
  windows: used.map(([id, label, usedPercent]) => ({
    id,
    label,
    ...fields(label),
    usedPercent,
    resetsAt: soon(),
  })),
})

async function render(node: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(node))

  return { container, unmount: () => act(() => root.unmount()) }
}

/** The classes of the element that reads when the window resets. */
async function resetClasses(usedPercent: number) {
  const { container, unmount } = await render(
    createElement(RuntimeUsageBar, { quota: quota(usedPercent) }),
  )

  try {
    const text = [...container.querySelectorAll('span')].find(
      (span) => span.children.length === 0 && /2h 1m/u.test(span.textContent ?? ''),
    )

    assert.ok(text, 'the reset is shown')

    return `${text.className} ${text.parentElement?.className ?? ''}`
  } finally {
    await unmount()
  }
}

test("in a runtime picker's single bar, a used-up window's reset reads in red", async () => {
  const classes = await resetClasses(100)

  assert.match(classes, /\btext-error\b/u)
  assert.doesNotMatch(classes, /\btext-tertiary\b/u)
})

const claude = windows(
  ['five_hour', '5-hour', 0],
  ['seven_day', 'Weekly', 82],
  ['seven_day_opus', 'Weekly · Opus', 88],
)

test('a runtime shows its 5-hour and weekly windows on a line each, with the others left out', async () => {
  const { container, unmount } = await render(createElement(RuntimeUsageRows, { quota: claude }))

  try {
    const text = container.textContent ?? ''

    assert.match(text, /5h.*100%.*2h 1m/u)
    assert.match(text, /Week.*18%.*2h 1m/u)
    assert.doesNotMatch(text, /Opus|12%/u)
    assert.equal(container.querySelectorAll('[role="progressbar"]').length, 2)
  } finally {
    await unmount()
  }
})

test('in a box of unknown width the gauge gives way first, then the names, never the reset', async () => {
  const { container, unmount } = await render(
    createElement(RuntimeUsageRows, { quota: claude, fluid: true }),
  )

  try {
    const grid = container.querySelector('span.grid')?.className ?? ''

    assert.match(
      grid,
      /grid-cols-\[minmax\(0,max-content\)_minmax\(1\.5rem,1fr\)_auto_max-content\]/u,
    )
    assert.doesNotMatch(grid, /\b\d+rem_/u, 'no fixed column width')
    // The tooltip's wrapper is shrink-to-fit unless told otherwise, which pins the gauge to its floor.
    assert.match(grid, /\bflex-1\b/u)
    assert.match(
      container.querySelector('span.grid')?.parentElement?.className ?? '',
      /\bw-full\b/u,
    )
  } finally {
    await unmount()
  }
})

test('a window with 20% or less left turns orange and a used-up one red', async () => {
  const { container, unmount } = await render(
    createElement(RuntimeUsageRows, {
      quota: windows(['primary', '5-hour', 80], ['secondary', 'Weekly', 100]),
    }),
  )

  try {
    const cell = (text: string) =>
      [...container.querySelectorAll('span')].find((span) => span.textContent === text)

    assert.match(cell('20%')?.className ?? '', /\btext-warning\b/u)
    assert.match(cell('0%')?.className ?? '', /\btext-error\b/u)
  } finally {
    await unmount()
  }
})

test('a runtime with no 5-hour or weekly window shows its one window under its own name', async () => {
  const { container, unmount } = await render(
    createElement(RuntimeUsageRows, { quota: windows(['period', 'Monthly', 45]) }),
  )

  try {
    assert.match(container.textContent ?? '', /Month.*55%/u)
    assert.equal(container.querySelectorAll('[role="progressbar"]').length, 1)
  } finally {
    await unmount()
  }
})

test('the composer chip drops the looser window when narrow and adds the reset of a used-up one', async () => {
  const { container, unmount } = await render(
    createElement(RuntimeUsageBar, {
      quota: windows(['primary', '5-hour', 0], ['secondary', 'Weekly', 100]),
      chip: true,
    }),
  )

  try {
    const lines = [...container.querySelectorAll('span')].filter(
      (span) =>
        /^(5h|Week)/u.test(span.textContent ?? '') && span.className.includes('whitespace-nowrap'),
    )
    const hides = (name: string) =>
      lines.find((line) => line.textContent?.startsWith(name))?.className.includes('hidden')

    assert.equal(hides('Week'), false, 'the used-up window stays when narrow')
    assert.equal(hides('5h'), true, 'the looser one waits for room')
    assert.match(container.textContent ?? '', /Week.*0%.*2h 1m/u)
    assert.equal(
      (container.textContent ?? '').match(/2h 1m/gu)?.length,
      1,
      'only the used-up reset',
    )
  } finally {
    await unmount()
  }
})

test('a window with no line of its own never decides which line the narrow chip keeps', async () => {
  const { container, unmount } = await render(
    createElement(RuntimeUsageBar, {
      quota: windows(
        ['primary', '5-hour', 0],
        ['secondary', 'Weekly', 82],
        ['opus', 'Weekly · Opus', 88],
      ),
      chip: true,
    }),
  )

  try {
    const hides = (name: string) =>
      [...container.querySelectorAll('span')]
        .find(
          (span) =>
            span.textContent?.startsWith(name) && span.className.includes('whitespace-nowrap'),
        )
        ?.className.includes('hidden')

    assert.equal(hides('Week'), false, 'the tighter line of the two stays')
    assert.equal(hides('5h'), true)
  } finally {
    await unmount()
  }
})

test("OpenCode Go's rolling window is its session line", async () => {
  const { container, unmount } = await render(
    createElement(RuntimeUsageRows, {
      quota: windows(
        ['rolling', 'Rolling window', 10],
        ['weekly', 'Weekly', 25],
        ['monthly', 'Monthly', 5],
      ),
    }),
  )

  try {
    assert.match(container.textContent ?? '', /Roll.*90%.*Week.*75%/u)
    assert.doesNotMatch(container.textContent ?? '', /95%/u)
    assert.doesNotMatch(container.textContent ?? '', /Rolling/u, 'the rolling window is no model')
  } finally {
    await unmount()
  }
})

const gemini = windows(
  ['gemini-5h', 'Gemini · 5-hour', 13.3],
  ['gemini-weekly', 'Gemini · Weekly', 14.7],
  ['3p-5h', 'Claude & GPT · 5-hour', 100],
  ['3p-weekly', 'Claude & GPT · Weekly', 30],
)

test('a runtime that meters per model reads its tightest 5h and Week windows, named by model', async () => {
  const { container, unmount } = await render(createElement(RuntimeUsageRows, { quota: gemini }))

  try {
    assert.match(container.textContent ?? '', /5h Claude & GPT.*0%.*Week Claude & GPT.*70%/u)
    assert.doesNotMatch(container.textContent ?? '', /Gemini/u)
  } finally {
    await unmount()
  }
})

test('a 5h and a Week window from different models each name their own model', async () => {
  const { container, unmount } = await render(
    createElement(RuntimeUsageRows, {
      quota: windows(
        ['gemini-5h', 'Gemini · 5-hour', 40],
        ['3p-weekly', 'Claude & GPT · Weekly', 10],
      ),
    }),
  )

  try {
    assert.match(container.textContent ?? '', /5h Gemini.*60%.*Week Claude & GPT.*90%/u)
  } finally {
    await unmount()
  }
})

test('Claude keeps its general Weekly line while a model has a tighter one', async () => {
  const { container, unmount } = await render(
    createElement(RuntimeUsageRows, {
      quota: windows(
        ['five_hour', '5-hour', 20],
        ['seven_day', 'Weekly', 18],
        ['seven_day_opus', 'Weekly · Opus', 88],
      ),
    }),
  )

  try {
    assert.match(container.textContent ?? '', /5h.*80%.*Week.*82%/u)
    assert.doesNotMatch(container.textContent ?? '', /Opus/u)
  } finally {
    await unmount()
  }
})

test('QuotaBar renders pace marker and accessible text when showPace is enabled', async () => {
  const now = new Date('2026-12-19T12:00:00Z')
  const fiveHour = {
    id: 'five_hour',
    label: '5-hour',
    usedPercent: 70,
    resetsAt: new Date(now.getTime() + 2.5 * 3_600_000).toISOString(),
  }
  const weekly = {
    id: 'seven_day',
    label: 'Weekly',
    usedPercent: 20,
    resetsAt: new Date(now.getTime() + 3.5 * 24 * 3_600_000).toISOString(),
  }
  const { container, unmount } = await render(
    createElement(
      'div',
      null,
      createElement(QuotaBar, {
        window: fiveHour,
        label: 'Session',
        now,
        showPace: true,
        className: 'h-1.5 w-10',
      }),
      createElement(QuotaBar, {
        window: weekly,
        label: 'Weekly',
        valueText: '80% left',
        now,
        showPace: true,
        className: 'h-1.5 w-10',
      }),
      createElement(QuotaBar, {
        window: fiveHour,
        label: 'Compact',
        now,
        className: 'h-1.5 w-10',
      }),
    ),
  )

  try {
    const bars = container.querySelectorAll('[role="progressbar"]')
    const markers = container.querySelectorAll('[data-pace-marker]')

    assert.equal(bars.length, 3)
    assert.equal(markers.length, 2, 'omits marker when showPace is not enabled')
    assert.equal(markers[0].getAttribute('data-pace-marker'), 'ahead')
    assert.equal(
      bars[0].getAttribute('aria-valuetext'),
      '30% left · Ahead of pace · 50% of window left',
    )
    assert.equal(markers[1].getAttribute('data-pace-marker'), 'under')
    assert.equal(
      bars[1].getAttribute('aria-valuetext'),
      '80% left · Under pace · 50% of window left',
    )
    assert.equal(bars[2].getAttribute('aria-valuetext'), null)
    // happy-dom strips clamp()/calc() when assigning el.style.left, so verify the style attribute via SSR.
    const markup = renderToStaticMarkup(
      createElement(QuotaBar, {
        window: fiveHour,
        label: 'Session',
        now,
        showPace: true,
        className: 'h-1.5 w-10',
      }),
    )

    assert.match(markup, /style="left:clamp\(2px, 50%, calc\(100% - 3px\)\)"/u)
  } finally {
    await unmount()
  }
})

test('QuotaBar omits pace marker for monthly, rolling, missing, or expired windows', async () => {
  const now = new Date('2026-12-19T12:00:00Z')
  const future = new Date(now.getTime() + 2 * 3_600_000).toISOString()
  const past = new Date(now.getTime() - 60_000).toISOString()
  const cases = [
    { id: 'monthly', label: 'Monthly', usedPercent: 40, resetsAt: future },
    { id: 'rolling', label: 'Rolling window', usedPercent: 40, resetsAt: future },
    { id: 'no-reset', label: '5-hour', usedPercent: 40, resetsAt: null },
    { id: 'expired', label: '5-hour', usedPercent: 40, resetsAt: past },
  ]
  const { container, unmount } = await render(
    createElement(
      'div',
      null,
      ...cases.map((window) =>
        createElement(QuotaBar, {
          key: window.id,
          window,
          label: window.label,
          valueText: '60% left',
          now,
          showPace: true,
          className: 'h-1.5 w-10',
        }),
      ),
    ),
  )

  try {
    assert.equal(container.querySelectorAll('[data-pace-marker]').length, 0)
    const bars = [...container.querySelectorAll('[role="progressbar"]')]

    assert.equal(bars.length, 4)
    for (const bar of bars) assert.equal(bar.getAttribute('aria-valuetext'), '60% left')
  } finally {
    await unmount()
  }
})

test('RuntimeUsageBar tooltip displays pace summary for fixed-duration windows', async () => {
  const resetsAt = new Date(Date.now() + 2.5 * 3_600_000).toISOString()
  const { container, unmount } = await render(
    createElement(RuntimeUsageBar, {
      quota: {
        runtimeId: 'rt-1',
        provider: 'claude-code',
        fetchedAt: new Date().toISOString(),
        available: true,
        windows: [{ id: 'five_hour', label: '5-hour', usedPercent: 75, resetsAt }],
      },
    }),
  )

  try {
    const trigger = container.firstElementChild as HTMLElement | null

    assert.ok(trigger, 'tooltip trigger exists')
    await act(() => {
      dom.document.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
      trigger.focus()
    })
    assert.match(dom.document.body.textContent ?? '', /5-hour: 25% left/u)
    assert.match(dom.document.body.textContent ?? '', /Ahead of pace · 50% of window left/u)
  } finally {
    await unmount()
  }
})
