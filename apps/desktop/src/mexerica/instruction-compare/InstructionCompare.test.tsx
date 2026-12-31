import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type {
  Comparison,
  ComparisonCase,
  ComparisonChoice,
  ComparisonOffer,
} from '../../../shared/mexerica/instruction-compare'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: { getItem: () => 'en', setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const names = ['Late order', 'Refund', 'Address', 'Size']
const offerCases = (count = 3) =>
  Array.from({ length: count }, (_, i) => ({
    id: `c${i + 1}`,
    title: names[i]!,
    prompt: `Request ${i + 1}`,
    watch: `Watch ${i + 1}`,
  }))
const answers = (each: { id: string }, i: number): ComparisonCase => ({
  ...each,
  answers: { a: `Old ${i + 1}`, b: `New ${i + 1}` },
})
const base = (over: Partial<Comparison> = {}): Comparison => {
  const cases = offerCases(3).map(answers)

  return {
    id: 'cmp',
    status: 'choosing',
    beforeRevision: 1,
    afterRevision: 2,
    progress: { done: 6, total: 6 },
    cases,
    createdAt: '2026-12-31T12:00:00.000Z',
    ...over,
  }
}

let offered = true
let supported = true
let beforeRevision: number | undefined = 1
let afterRevision: number | undefined = 2
let caseCount = 3
let openComparison: Comparison | undefined
let openAfterStartError: Comparison | undefined
let current: Comparison | undefined
let startResult: Comparison | (() => Comparison) | undefined
let startError: Error | undefined
let stopResult: Comparison | undefined
let stopError: Error | undefined
let resumeResult: Comparison | undefined
let resumeError: Error | undefined
let chooseError: Error | undefined
let chooseHandler:
  | ((request: { caseId: string; choice: ComparisonChoice }, now: Comparison) => Comparison)
  | undefined
let offerError: Error | undefined
let restoreRequests: unknown[] = []
const calls: [string, unknown][] = []

const errorWith = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'server text', code })}`)

Object.assign(dom, {
  api: {
    mexericaInstructionCompareOffered: async () => offered,
    mexericaInstructionComparisons: async (): Promise<ComparisonOffer | null> => {
      calls.push(['offer'])

      if (offerError) throw offerError
      const open =
        openComparison ?? (current && current.status !== 'finished' ? current : undefined)

      return {
        supported,
        ...(beforeRevision !== undefined ? { beforeRevision } : {}),
        ...(afterRevision !== undefined ? { afterRevision } : {}),
        cases: offerCases(caseCount),
        ...(open ? { comparison: open } : {}),
      }
    },
    mexericaStartInstructionComparison: async (request: unknown) => {
      calls.push(['start', request])
      if (startError) {
        if (openAfterStartError) openComparison = openAfterStartError
        throw startError
      }
      const item = typeof startResult === 'function' ? startResult() : (startResult as Comparison)

      current = item

      return item
    },
    mexericaInstructionComparison: async (request: unknown) => {
      calls.push(['get', request])

      return current ?? openComparison
    },
    mexericaStopInstructionComparison: async (request: unknown) => {
      calls.push(['stop', request])
      if (stopError) throw stopError
      current = stopResult ?? { ...(current ?? openComparison)!, status: 'stopped' }

      return current
    },
    mexericaResumeInstructionComparison: async (request: unknown) => {
      calls.push(['resume', request])
      if (resumeError) throw resumeError
      current = resumeResult ?? { ...(current ?? openComparison)!, status: 'running' }

      return current
    },
    mexericaChooseInstructionComparison: async (request: {
      caseId: string
      choice: ComparisonChoice
    }) => {
      calls.push(['choose', request])
      if (chooseError) throw chooseError

      current = chooseHandler
        ? chooseHandler(request, current ?? openComparison!)
        : { ...(current ?? openComparison)!, status: 'finished' }

      return current
    },
    mexericaRestoreInstructions: async (request: unknown) => {
      restoreRequests.push(request)

      return { instructions: 'Old instructions.', revision: 3 }
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { toast } = await import('../../components/ui/toast')
const { InstructionCompareOffer } = await import('./CompareOffer')
const { closeBotInterview, useBotInterviewRequest } = await import('../bot-interview/open')

const Asked = () => <p>asked for {useBotInterviewRequest()?.sessionId ?? 'nobody'}</p>

const shown: { kind: string; title: string; description?: string }[] = []

toast.error = ((title: unknown, description?: unknown) => {
  shown.push({
    kind: 'error',
    title: String(title),
    description: description === undefined ? undefined : String(description),
  })
}) as typeof toast.error
toast.apiError = ((title: unknown, error: unknown, opts?: { fallback?: string }) => {
  shown.push({
    kind: 'apiError',
    title: String(title),
    description: opts?.fallback ?? String(error),
  })
}) as typeof toast.apiError
toast.success = ((title: unknown) => {
  shown.push({ kind: 'success', title: String(title) })
}) as typeof toast.success

beforeEach(() => {
  closeBotInterview()
  offered = true
  supported = true
  beforeRevision = 1
  afterRevision = 2
  caseCount = 3
  openComparison = undefined
  openAfterStartError = undefined
  current = undefined
  startResult = undefined
  startError = undefined
  stopResult = undefined
  stopError = undefined
  resumeResult = undefined
  resumeError = undefined
  chooseError = undefined
  chooseHandler = undefined
  offerError = undefined
  restoreRequests = []
  calls.length = 0
  shown.length = 0
  queryClient.clear()
  dom.document.body.innerHTML = ''
})

const settle = async (ms = 20) => {
  for (let tries = 0; tries < 6; tries++) await act(() => Bun.sleep(ms))
}
const body = () => dom.document.body as unknown as HTMLElement
const text = () => body().textContent ?? ''
const button = (label: string) =>
  [...body().querySelectorAll('button')].find((one) => one.textContent?.trim() === label) as
    HTMLButtonElement | undefined
const press = async (label: string) => {
  const found = button(label)

  assert.ok(found, `no button "${label}" in ${text()}`)
  await act(async () => found.click())
  await settle()
}
const checkboxes = () => [...body().querySelectorAll<HTMLElement>('[role="checkbox"]')]

async function open(
  props: { saved?: boolean; saves?: number; onRestored?: (text: string) => void } = {},
) {
  const node = dom.document.createElement('div')
  const root = createRoot(node as unknown as HTMLElement)

  dom.document.body.append(node)
  await act(async () =>
    root.render(
      <>
        <InstructionCompareOffer
          teamId="team"
          sessionId="bot"
          name="Lia"
          saved={props.saved ?? true}
          saves={props.saves ?? 1}
          onRestored={props.onRestored}
        />
        <Asked />
      </>,
    ),
  )
  await settle()

  return {
    unmount: async () => {
      await act(async () => root.unmount())
      node.remove()
      queryClient.clear()
      dom.document.body.innerHTML = ''
      await settle(5)
    },
  }
}

async function run(work: () => Promise<void>, props?: Parameters<typeof open>[0]) {
  const view = await open(props)

  try {
    await work()
  } finally {
    await view.unmount()
  }
}

test('an older server, fewer than 3 cases or no earlier version shows no offer', async () => {
  offered = false
  await run(async () => {
    assert.doesNotMatch(text(), /Want to see if the change helped/)
  })
  offered = true
  caseCount = 2
  await run(async () => {
    assert.doesNotMatch(text(), /Want to see if the change helped/)
    assert.match(text(), /Lia needs 3 cases approved in Interview. Approved so far: 2\./)
    assert.equal(button('Compare before and after'), undefined)
    await press('Interview Lia')
    assert.match(text(), /asked for bot/)
    await press('Not now')
    assert.doesNotMatch(text(), /needs 3 cases/)
  })
  caseCount = 3
  supported = false
  await run(async () => {
    assert.doesNotMatch(text(), /Want to see if the change helped/)
  })
  supported = true
  beforeRevision = undefined
  await run(async () => {
    assert.doesNotMatch(text(), /Want to see if the change helped/)
  })
  beforeRevision = 1
  offerError = new Error('fetch failed')
  await run(async () => {
    assert.doesNotMatch(text(), /Want to see if the change helped/)
    assert.deepEqual(shown, [])
  })
})

test('the warning counts two AI calls per chosen case and stops below three', async () => {
  caseCount = 4
  await run(async () => {
    await press('Compare before and after')
    assert.match(text(), /This uses your AI/)
    assert.match(text(), /8 calls on the AI account you connected to Lia: two per case/)
    assert.match(text(), /4 cases · 8 calls/)
    assert.equal(checkboxes().length, 4)
    await act(async () => checkboxes()[3]!.click())
    await settle()
    assert.match(text(), /6 calls on the AI account/)
    assert.match(text(), /3 cases · 6 calls/)
    await act(async () => checkboxes()[0]!.click())
    await act(async () => checkboxes()[1]!.click())
    await settle()
    assert.match(text(), /6 to 10 calls/)
    assert.match(text(), /Choose at least 3 cases/)
    assert.equal(button('Compare')?.disabled, true)
  })
})

test('the app id is reused when the same request is retried', async () => {
  startError = new Error('fetch failed')
  await run(async () => {
    await press('Compare before and after')
    await press('Compare')
    const first = calls.filter(([name]) => name === 'start')[0]?.[1] as { id: string }

    assert.ok(first.id)
    startError = undefined
    startResult = base({ status: 'running', progress: { done: 0, total: 6 } })
    await press('Compare')
    const second = calls.filter(([name]) => name === 'start')[1]?.[1] as { id: string }

    assert.equal(second.id, first.id)
    assert.match(text(), /Preparing the answers/)
  })
})

test('stopping shows the failure reason and continuing asks only the rest', async () => {
  const running = base({
    status: 'running',
    progress: { done: 2, total: 6 },
    cases: offerCases(3),
  })

  openComparison = running
  stopResult = { ...running, status: 'stopped', failure: 'limit' }
  resumeResult = { ...running, status: 'running' }
  await run(
    async () => {
      assert.match(text(), /Preparing the answers/)
      assert.match(text(), /2 of 6 answers ready/)
      assert.match(text(), /Ready/)
      assert.match(text(), /In queue/)
      await press('Stop')
      assert.deepEqual(calls.find(([name]) => name === 'stop')?.[1], {
        teamId: 'team',
        sessionId: 'bot',
        id: 'cmp',
      })
      assert.match(text(), /The comparison stopped/)
      assert.match(text(), /You reached today’s limit of tests/)
      assert.match(text(), /4 calls left/)
      assert.match(text(), /Continue where it stopped/)
      await press('Continue')
      assert.deepEqual(calls.find(([name]) => name === 'resume')?.[1], {
        teamId: 'team',
        sessionId: 'bot',
        id: 'cmp',
      })
      assert.match(text(), /Preparing the answers/)
    },
    { saved: false },
  )
})

test('reopening returns to the open comparison and keeps choices already made', async () => {
  const choosing = base({
    status: 'choosing',
    progress: { done: 8, total: 8 },
    cases: offerCases(4).map((each, i) => ({
      ...answers(each, i),
      ...(i === 0 ? { choice: 'a' as const } : {}),
      ...(i === 2 ? { same: true as const } : {}),
    })),
  })

  openComparison = choosing
  await run(
    async () => {
      assert.match(text(), /Case 2 of 4: Refund/)
      await press('Back')
      assert.match(text(), /Case 1 of 4: Late order/)
      assert.equal(button('A is better')?.getAttribute('aria-pressed'), 'true')
    },
    { saved: false },
  )
  openComparison = { ...choosing, status: 'stopped', failure: 'offline' }
  await run(
    async () => {
      assert.match(text(), /The comparison stopped/)
      assert.match(text(), /The computer that runs this Agent is offline/)
      assert.ok(button('Continue'))
    },
    { saved: false },
  )
})

test('blind choice hides the new side until finished, then reveals sides and totals', async () => {
  const hidden = base({
    status: 'choosing',
    cases: offerCases(3).map((each, i) => ({
      ...answers(each, i),
      newSide: (i === 0 ? 'b' : i === 1 ? 'a' : 'b') as 'a' | 'b',
    })),
  })

  openComparison = { ...hidden, totals: { new: 0, old: 3, tie: 0, same: 0 } }
  chooseHandler = (request, now) => {
    const cases = now.cases.map((each) =>
      each.id === request.caseId ? { ...each, choice: request.choice } : each,
    )
    const done = cases.every((each) => each.same || each.choice)

    return {
      ...now,
      status: done ? 'finished' : 'choosing',
      cases,
      ...(done
        ? {
            totals: {
              new: cases.filter((each) => !each.same && each.choice === each.newSide).length,
              old: cases.filter(
                (each) => !each.same && each.choice !== 'tie' && each.choice !== each.newSide,
              ).length,
              tie: cases.filter((each) => each.choice === 'tie').length,
              same: cases.filter((each) => each.same).length,
            },
          }
        : {}),
    }
  }
  await run(
    async () => {
      assert.match(text(), /Case 1 of 3: Late order/)
      assert.match(text(), /Old 1/)
      assert.match(text(), /New 1/)
      assert.doesNotMatch(text(), /Before|After|Better: new|Better: old|You preferred|was A|was B/)
      assert.doesNotMatch(body().innerHTML, /newSide|totals/)
      await act(async () => button('A is better')!.click())
      await press('Next case')
      assert.deepEqual(calls.find(([name]) => name === 'choose')?.[1], {
        teamId: 'team',
        sessionId: 'bot',
        id: 'cmp',
        caseId: 'c1',
        choice: 'a',
      })
      assert.match(text(), /Case 2 of 3: Refund/)
      await act(async () => button('A is better')!.click())
      await press('Next case')
      assert.match(text(), /Case 3 of 3: Address/)
      await act(async () => button('Either way')!.click())
      await press('See the result')
      assert.match(text(), /It was a tie/)
      assert.match(text(), /New better in 1, old better in 1, no difference in 1\./)
      assert.match(text(), /Better: old/)
      assert.match(text(), /Better: new/)
      assert.match(text(), /Before \(was A\)/)
      assert.match(text(), /After \(was B\)/)
      assert.ok(button('Keep the new ones'))
      assert.ok(button('Back to the old ones'))
      await press('Keep the new ones')
      assert.deepEqual(shown.at(-1), {
        kind: 'success',
        title: 'The new instructions stay in effect.',
      })
    },
    { saved: false },
  )
})

test('when every answer is the same the result says nothing changed and restores the old text', async () => {
  const restored: string[] = []
  const same = base({
    status: 'finished',
    cases: offerCases(3).map((each, i) => ({
      ...answers(each, i),
      answers: { a: `Same ${i + 1}`, b: `Same ${i + 1}` },
      same: true as const,
      newSide: 'a' as const,
    })),
    totals: { new: 0, old: 0, tie: 0, same: 3 },
  })

  startResult = same
  await run(
    async () => {
      await press('Compare before and after')
      await press('Compare')
      assert.match(text(), /Nothing changed in the 3 cases/)
      assert.match(text(), /The answers were the same with the old and the new instructions\./)
      assert.match(text(), /Nothing changed/)
      assert.match(text(), /Same 1/)
      await press('Back to the old ones')
      assert.deepEqual(restoreRequests, [
        { teamId: 'team', sessionId: 'bot', revision: 1, expectedRevision: 2 },
      ])
      assert.deepEqual(restored, ['Old instructions.'])
      assert.deepEqual(shown.at(-1), {
        kind: 'success',
        title: 'The old instructions are back. The new ones stay in Versions.',
      })
    },
    { saved: true, saves: 1, onRestored: (value) => void restored.push(value) },
  )
})

test('a conflict or another comparison running is said in words, and the running one opens', async () => {
  startResult = base({ status: 'running', progress: { done: 0, total: 6 } })
  startError = errorWith('conflict')
  await run(async () => {
    await press('Compare before and after')
    await press('Compare')
    assert.deepEqual(shown.at(-1), {
      kind: 'error',
      title: 'Could not start the comparison',
      description: 'The instructions changed. Open the comparison again.',
    })
    assert.equal(button('Compare'), undefined)
  })
  startError = errorWith('interview_running')
  openAfterStartError = base({ status: 'running', progress: { done: 0, total: 6 } })
  openComparison = undefined
  calls.length = 0
  await run(async () => {
    await press('Compare before and after')
    await press('Compare')
    assert.deepEqual(shown.at(-1), {
      kind: 'error',
      title: 'Could not start the comparison',
      description: 'Another comparison is still running. Wait for it or stop it.',
    })
    assert.match(text(), /Preparing the answers/)
    assert.equal(
      calls.some(([name]) => name === 'offer'),
      true,
    )
  })
})
