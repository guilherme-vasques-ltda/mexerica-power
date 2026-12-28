// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

type Answer = 'running' | 'complete' | Error

let answer: Answer = 'running'
let reads: number[] = []
let toasts: string[] = []

mock.module('../../api', () => ({
  api: {
    dashboardsList: async () => [{ id: 'd', name: 'Board' }],
    dashboardsGet: async () => {
      reads.push(Date.now())
      if (answer instanceof Error) throw answer

      return {
        dashboard: { id: 'd', name: 'Board', layout: [] },
        panels: [{ id: 'p', currentSnapshot: { status: answer } }],
      }
    },
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (title: string) => {
      toasts.push(title)
    },
  },
}))

const { useDashboardData } = await import('./useDashboardData')

const dom = new Window()

Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  IS_REACT_ACT_ENVIRONMENT: true,
})

function Board() {
  const { detail } = useDashboardData({ teamId: 't', refreshKey: 0, selectedId: 'd' })

  return createElement('p', null, detail?.panels[0]?.currentSnapshot?.status)
}

const wait = async (ms: number) => {
  for (let i = 0; i < ms; i += 500)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500))
    })
}

/** The board open on a panel that runs. */
async function open() {
  answer = 'running'
  reads = []
  toasts = []
  const box = dom.document.createElement('div')
  const root = createRoot(box as unknown as HTMLElement)

  await act(async () => root.render(createElement(Board)))
  await wait(3000)
  expect(box.textContent).toBe('running')

  return { box, close: () => act(async () => root.unmount()) }
}

test('a panel that ended shows it after a read that failed', async () => {
  const { box, close } = await open()

  answer = new Error('HTTP 502')
  await wait(3000)
  answer = 'complete'
  await wait(20_000)
  expect(box.textContent).toBe('complete')
  const settled = reads.length

  await wait(120_000)
  expect(reads).toHaveLength(settled)
  expect(toasts).toEqual([])
  await close()
})

test('an outage is asked less often each time, at most once a minute', async () => {
  const { close } = await open()
  const before = reads.length

  answer = new Error('fetch failed')
  await wait(10 * 60_000)
  const failed = reads.slice(before)
  const gaps = failed.slice(1).map((at, i) => Math.round((at - failed[i]!) / 1000))

  expect(gaps.slice(0, 6)).toEqual([5, 10, 20, 40, 60, 60])
  expect(Math.max(...gaps)).toBe(60)
  await close()
})

test('leaving after a failed read stops the reads', async () => {
  const { close } = await open()

  answer = new Error('HTTP 502')
  await wait(3000)
  await close()
  const left = reads.length

  await new Promise((resolve) => setTimeout(resolve, 5 * 60_000))
  expect(reads).toHaveLength(left)
})
