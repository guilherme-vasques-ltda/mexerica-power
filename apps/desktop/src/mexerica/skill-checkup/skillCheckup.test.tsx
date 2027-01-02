import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { parseCheckup } from '../../../shared/mexerica/skill-checkup.ts'

import type { TeamSkillSummary } from '../../api'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: { getItem: () => null, setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const passage = { code: 'skips_approval', path: 'SKILL.md' }
const names = ['answers', 'dunning', 'reminders', 'rental', 'fine']
const calls: unknown[][] = []
let offered = true
const changing =
  (name: string) =>
  async (...args: unknown[]) => {
    calls.push([name, ...args])

    return {}
  }

Object.assign(dom, {
  api: {
    mexericaSkillCheckupOffered: async () => offered,
    mexericaSkillCheckup: async () =>
      parseCheckup({
        skills: [
          {
            name: 'answers',
            problems: [{ kind: 'attention', ...passage, line: 9, text: 'without asking' }],
          },
          { name: 'dunning', problems: [{ kind: 'twin', code: 'twin', other: 'reminders' }] },
          { name: 'reminders', problems: [] },
          { name: 'rental', problems: [{ kind: 'off', code: 'missing_description' }] },
          { name: 'fine', problems: [{ kind: 'from a newer server', code: 'x' }] },
        ],
      }),
    mexericaSkillPassages: async () => ({
      digest: 'd'.repeat(64),
      passages: [
        { line: 9, text: 'without asking' },
        { line: 20, text: 'do not ask' },
      ],
    }),
    mexericaSkillRemovePassages: changing('remove'),
    mexericaSkillDescribe: changing('describe'),
    teamSkillsDeleteSkill: changing('delete'),
  },
})

const { createRoot } = await import('react-dom/client')
const { useSkillCheckup } = await import('./useSkillCheckup')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))
const rows = names.map((name) => ({
  name,
  displayName: name,
  description: `About ${name}`,
})) as TeamSkillSummary[]

async function show(can = { canEdit: true, canDelete: true }, visible = rows) {
  function Page() {
    const { strip, results } = useSkillCheckup('team', 'team', {
      list: null,
      rows: visible,
      all: rows,
      ...can,
      open: changing('open'),
      changed: () => {},
      menu: () => {},
    })

    return (
      <>
        {strip}
        {results}
      </>
    )
  }

  const node = document.createElement('div')

  document.body.append(node)
  const root = createRoot(node)

  await act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <Page />
      </QueryClientProvider>,
    ),
  )
  await settle()
  const all = () => [...document.querySelectorAll('button')]

  return {
    node,
    labels: () => all().map((button) => button.textContent.trim()),
    /** The last one with the label: a dialog comes after the list. */
    press: async (label: string) => {
      const button = all().findLast((one) => one.textContent.trim() === label)

      assert.ok(button, label)
      await act(() => button.click())
      await settle()
    },
    close: async () => {
      await act(() => root.unmount())
      node.remove()
      calls.length = 0
    },
  }
}

test('an old server shows nothing, and nothing is analyzed before the click', async () => {
  offered = false
  const old = await show()

  assert.equal(old.node.textContent, '')
  await old.close()
  offered = true
  const page = await show()

  assert.ok(!page.node.textContent.includes('What we found'))
  await page.press('Analyze all')
  assert.ok(page.node.textContent.includes('Skills analyzed: 5'))
  assert.ok(page.node.textContent.includes('It looks like “reminders”'))
  // A problem this version does not know is left out.
  assert.ok(page.node.textContent.includes('Good to use2'))
  await page.close()
})

test('each repair shows what changes, and only its own button changes it', async () => {
  const page = await show()

  await page.press('Analyze all')
  await page.press('Take out this passage')
  assert.ok(document.body.textContent.includes('do not ask'), 'every place it takes out')
  await page.press('Cancel')
  await page.press('Keep one of them')
  await page.press('Delete the other one')
  await page.press('Cancel')
  await page.press('Write description')
  await page.press('Save')
  await page.press('Cancel')
  assert.deepEqual(calls, [])

  await page.press('Take out this passage')
  await page.press('Take out this passage')
  assert.deepEqual(calls, [
    ['remove', 'team', 'team', { name: 'answers', ...passage, digest: 'd'.repeat(64) }],
  ])
  calls.length = 0
  await page.press('Keep one of them')
  const [, kept] = document.querySelectorAll<HTMLElement>('[role="radio"]')

  await act(() => kept?.click())
  await page.press('Delete dunning')
  assert.deepEqual(calls, [['delete', 'team', 'dunning', 'team']])
  await page.close()
})

test('a person who cannot change skills only sees', async () => {
  const page = await show({ canEdit: false, canDelete: false })

  await page.press('Analyze all')
  const labels = page.labels()

  for (const label of ['Take out this passage', 'Keep one of them', 'Write description'])
    assert.ok(!labels.includes(label), label)
  assert.ok(labels.includes('See where'))
  await page.close()
})

test('a search that hides the other skill of a pair still says what it does', async () => {
  const page = await show(
    undefined,
    rows.filter(({ name }) => name === 'dunning'),
  )

  await page.press('Analyze all')
  await page.press('Keep one of them')
  assert.ok(document.body.textContent.includes('About reminders'))
  await page.press('Cancel')
  await page.close()
})
