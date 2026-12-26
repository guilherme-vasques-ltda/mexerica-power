import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { before, mock, test } from 'node:test'
import { runInNewContext } from 'node:vm'

import { Window } from 'happy-dom'

import type { BrowserCall } from '../../main/local-runtime/browser-stream.ts'
import type * as browserActions from './index.ts'
import type { PageEntry } from './page.ts'
import type { BrowserStep } from './steps.ts'
import type { WebContents } from 'electron'
import type { TestContext } from 'node:test'

let actions: typeof browserActions

before(async () => {
  mock.module('electron', { namedExports: { nativeImage: {} } })
  actions = await import('./index.ts')
})

const fixture = (t: TestContext, body = '<button>Confirm</button><p>Ready</p>') => {
  const window = new Window({ url: 'https://example.com/one?private=123' })

  t.after(() => window.happyDOM.close())
  const {
    document,
    location,
    HTMLElement,
    HTMLSelectElement,
    NodeFilter,
    Event,
    MutationObserver,
  } = window
  const world = {
    window,
    document,
    location,
    HTMLElement,
    HTMLSelectElement,
    NodeFilter,
    Event,
    MutationObserver,
    innerWidth: 800,
    innerHeight: 600,
  }

  document.body.innerHTML = body
  const items = Array.from(document.querySelectorAll('*'))

  for (const [i, element] of items.entries()) {
    element.getBoundingClientRect = () => new window.DOMRect(0, i * 30, 180, 28)
    element.checkVisibility = () => true
  }
  document.elementFromPoint = (_x, y) => items[Math.floor(y / 30)] ?? null
  let clicks = 0

  document.querySelector('button')?.addEventListener('click', () => {
    clicks++
  })
  const target = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    executeJavaScriptInIsolatedWorld: async (id: number, scripts: { code: string }[]) => {
      assert.equal(id, 1001)

      // eslint-disable-next-line sonarjs/code-eval -- Only the bundled page program and local fixture data run here.
      return structuredClone(runInNewContext(scripts[0].code, world) as unknown)
    },
  }) as unknown as WebContents
  const run = (
    call: Pick<BrowserCall, 'action'> & Partial<BrowserCall>,
    approve = async (_description: string) => true,
  ) =>
    actions.runStructured(
      target,
      { team: 't', session: 's', turn: '1', tab: 3, ...call },
      () => true,
      approve,
    )
  const look = () =>
    run({ action: 'look' }) as Promise<{ revision: string; origin: string; entries: PageEntry[] }>
  const click: BrowserStep = { kind: 'click', ref: 'e1' }

  return { run, look, target, click, clicks: () => clicks, document }
}

test('look never includes the URL path, input values or their repetitions in labels', async (t) => {
  const { look } = fixture(
    t,
    '<input placeholder="Search" value="private-value"><button>Check private-value</button><h1>Store</h1>',
  )
  const result = await look()

  assert.equal(result.origin, 'https://example.com')
  assert.equal(JSON.stringify(result).includes('private'), false)
  assert.deepEqual(
    result.entries.map((entry) => entry.name),
    ['Search', 'Store'],
  )
})

test('private forms require a handoff before reading or verifying', async (t) => {
  for (const field of [
    'type="password"',
    'autocomplete="one-time-code"',
    'name="cc-number"',
    'aria-label="Senha"',
  ]) {
    const { look, run } = fixture(t, `<input ${field}><h1>Hello</h1>`)

    await assert.rejects(look, /handoff/)
    await assert.rejects(run({ action: 'verify', expected: 'Hello' }), /handoff/)
  }
})

test('a delta keeps stable references only on the same page and turn', async (t) => {
  const { look, run, document } = fixture(
    t,
    '<button>Confirm</button><p>Ready</p><p>Another paragraph that will not change</p>',
  )
  const first = await look()

  const paragraph = document.querySelector('p')

  assert.ok(paragraph)
  paragraph.textContent = 'Waiting'
  const newer = (await run({ action: 'look', since: first.revision })) as {
    revision: string
    changed: PageEntry[]
  }

  assert.deepEqual(newer.changed, [{ ref: 'e2', role: 'text', name: 'Waiting' }])
  const next = (await run({ action: 'look', turn: '2', since: newer.revision })) as {
    entries: PageEntry[]
  }

  assert.equal(next.entries.length, 3)
})

test('a click requires its own approval, consumes the revision and is not verification', async (t) => {
  const { look, run, click, clicks } = fixture(t)
  const { revision } = await look()
  const act = { action: 'act' as const, revision, steps: [click] }

  const result = await run(act, async (description) => {
    assert.equal(description, 'https://example.com\nConfirm')

    return true
  })

  assert.deepEqual(result, { steps: ['dispatched'], verifyBeforeRetry: true })
  await assert.rejects(run(act), /expired/)
  assert.equal(clicks(), 1)
  const checked = (await run({ action: 'verify', expected: 'Confirm' })) as { matched: boolean }

  assert.equal(checked.matched, false)
  assert.deepEqual(await run({ action: 'verify', expected: 'Ready' }), {
    origin: 'https://example.com',
    matched: true,
    evidence: 'Ready',
    truncated: false,
  })
})

test('a hold, stream disconnect or refusal while approving prevents dispatch', async (t) => {
  const { look, run, target, click, clicks } = fixture(t)

  for (const reason of ['hold', 'disconnect', 'refuse']) {
    const abort = new AbortController()
    const { revision } = await look()
    const act = run({ action: 'act', revision, steps: [click], signal: abort.signal }, async () => {
      if (reason === 'hold') actions.forgetPage(target)
      if (reason === 'disconnect') abort.abort()

      return reason !== 'refuse'
    })

    if (reason === 'refuse') assert.deepEqual(await act, { steps: [], stopped: 'refused' })
    else await assert.rejects(act, /ended/)
  }
  assert.equal(clicks(), 0)
})

test('changed amount or target invalidates a pending approval', async (t) => {
  const { document, look, run, click, clicks } = fixture(
    t,
    '<button>Submit</button><input value="10">',
  )

  const input = document.querySelector('input')
  const button = document.querySelector('button')

  assert.ok(input && button)
  for (const change of [
    () => {
      input.value = '20'
    },
    () => {
      button.textContent = 'Other action'
    },
  ]) {
    const { revision } = await look()
    const result = (await run({ action: 'act', revision, steps: [click] }, async () => {
      change()

      return true
    })) as { stopped: string }

    assert.match(result.stopped, /changed/)
  }
  assert.equal(clicks(), 0)
})

test('a batch stops on refusal, a new turn and a forged step never write', async (t) => {
  const { document, look, run, clicks } = fixture(
    t,
    '<input placeholder="Search"><select aria-label="Region"><option>One</option><option>Two</option></select><button>Apply</button>',
  )
  const { revision } = await look()
  const steps: BrowserStep[] = [
    { kind: 'fill', ref: 'e1', text: 'Flowers' },
    { kind: 'select', ref: 'e2', text: 'Two' },
    { kind: 'click', ref: 'e3' },
  ]

  await assert.rejects(run({ action: 'act', revision, steps, turn: '2' }), /expired/)
  await assert.rejects(
    run({ action: 'act', revision, steps: [{ kind: 'eval' } as unknown as BrowserStep] }),
    /Invalid steps/,
  )
  const result = await run(
    { action: 'act', revision, steps },
    async (desc) => !desc.includes('Apply'),
  )

  assert.deepEqual(result, { steps: ['confirmed', 'confirmed'], stopped: 'refused' })
  assert.equal(document.querySelector('input')?.value, 'Flowers')
  assert.equal(document.querySelector('select')?.value, 'Two')
  assert.equal(clicks(), 0)
})
