import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { SkillLink } from './contract'
import type { GithubSkillUpdate } from '../../api'
import type { GithubSkillUpdateInput } from '../../../shared/types/plan-types'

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

const oldCommit = 'a'.repeat(40)
const newCommit = 'b'.repeat(40)
const changes = { added: [], changed: ['SKILL.md'], removed: [] }
const link: SkillLink = {
  name: 'invoices',
  repo: 'example/skills',
  ref: null,
  path: 'skills/invoices',
  commitSha: oldCommit,
  fromPack: false,
  mode: 'notify',
  update: { latestCommit: newCommit, changes, executables: [] },
  missing: false,
  checkedAt: null,
}
const review: GithubSkillUpdate = {
  name: link.name,
  repo: link.repo,
  ref: link.ref,
  path: link.path,
  installedCommit: oldCommit,
  latestCommit: newCommit,
  status: 'update_available',
  edited: true,
  changes,
  problem: null,
  reviewKey: 'd'.repeat(64),
  instructions: {
    current: 'Check each invoice with Finance.',
    incoming: 'Check each invoice with the project owner.',
    original: 'File each invoice.',
  },
}

let reported: GithubSkillUpdate
let updates: GithubSkillUpdateInput[]
let skipped: string[]
let reads: unknown[][]
let failUpdate: boolean

Object.assign(dom, {
  api: {
    teamSkillsGithubUpdates: async (...args: unknown[]) => {
      reads.push(args)

      return { updates: [reported] }
    },
    teamSkillsGithubUpdate: async (_teamId: string, input: GithubSkillUpdateInput) => {
      if (failUpdate) throw new Error('The skill changed while it was reviewed')
      updates.push(input)

      return { updated: [review] }
    },
    mexericaSkillLinkSkip: async (_team: string, _name: string, commit: string) => {
      skipped.push(commit)
    },
  },
  matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
})

const { createRoot } = await import('react-dom/client')
const { Review } = await import('./SkillLinkReview')
const body = () => dom.document.body as unknown as HTMLElement
const button = (label: string) =>
  [...body().querySelectorAll('button')].find((node) => node.textContent?.trim() === label)
const press = async (label: string) => {
  const node = button(label)

  assert.ok(node, `missing action "${label}"`)
  assert.equal(node.disabled, false)
  await act(async () => node.click())
}

beforeEach(() => {
  reported = { ...review }
  updates = []
  skipped = []
  reads = []
  failUpdate = false
})

async function open(run: () => Promise<void>, skill = link) {
  const node = dom.document.createElement('div')
  const root = createRoot(node as unknown as HTMLElement)

  dom.document.body.append(node)
  try {
    await act(() =>
      root.render(<Review teamId="team" scope="personal" link={skill} onDone={() => {}} />),
    )
    await run()
  } finally {
    await act(() => root.unmount())
    node.remove()
  }
}

test('compares the named skill in its scope, and keeps edited files by choice', async () => {
  await open(async () => {
    await press('Review skill update')
    assert.deepEqual(reads, [['team', 'personal', 'invoices']])
    assert.match(body().textContent, /Your versionNew version/)
    assert.match(body().textContent, /Check each invoice with Finance\./)
    assert.match(body().textContent, /Check each invoice with the project owner\./)
    assert.match(body().textContent, /Your edits since installing/)
    assert.equal(button('Update to bbbbbbb')?.disabled, true)
    await press('Keep my version')
    assert.deepEqual(skipped, [newCommit])
    assert.deepEqual(updates, [])
    assert.match(body().textContent, /Your version was kept/)
    await press('Review again')
    assert.equal(reads.length, 2)
    assert.equal(button('Update to bbbbbbb')?.disabled, true)
  })
})

test('reopening a kept update starts without replacement consent', async () => {
  await open(
    async () => {
      assert.match(body().textContent, /Your version was kept/)
      await press('Review again')
      assert.equal(button('Update to bbbbbbb')?.disabled, true)
    },
    { ...link, update: null, skippedCommit: newCommit },
  )
})

test('says the version was kept once the reloaded list does', async () => {
  const node = dom.document.createElement('div')
  const root = createRoot(node as unknown as HTMLElement)
  const show = (skill: SkillLink) =>
    act(() => root.render(<Review teamId="team" scope="personal" link={skill} onDone={() => {}} />))

  dom.document.body.append(node)
  await show({ ...link, update: null })
  assert.doesNotMatch(body().textContent, /Your version was kept/)
  await show({ ...link, update: null, skippedCommit: oldCommit })
  assert.match(body().textContent, /Your version was kept/)
  await act(() => root.unmount())
  node.remove()
})

test('the reviewed snapshot is sent only after the person confirms replacement', async () => {
  await open(async () => {
    await press('Review skill update')
    const check = body().querySelector<HTMLInputElement>('input[type="checkbox"]')

    assert.ok(check)
    await act(() => check.click())
    await press('Update to bbbbbbb')
    assert.deepEqual(updates, [
      {
        names: ['invoices'],
        overwriteEdited: ['invoices'],
        commits: { invoices: newCommit },
        reviewed: { invoices: review.reviewKey },
      },
    ])
  })
})

test('the prior confirmation is cleared when the server asks for a fresh review', async () => {
  failUpdate = true
  await open(async () => {
    await press('Review skill update')
    const check = body().querySelector<HTMLInputElement>('input[type="checkbox"]')

    assert.ok(check)
    await act(() => check.click())
    await press('Update to bbbbbbb')
    assert.deepEqual(updates, [])
    await press('Review again')
    assert.equal(button('Update to bbbbbbb')?.disabled, true)
  })
})

test('names the files edited here that the update would replace', async () => {
  reported = { ...review, edits: ['limits.md', 'run.py'], executables: ['run.py'] }
  await open(async () => {
    await press('Review skill update')
    assert.match(body().textContent, /These files were changed here/)
    assert.deepEqual(
      [...body().querySelectorAll('li')].map((node) => node.textContent),
      ['limits.md', 'run.py'],
    )
    assert.match(body().textContent, /This version brings scripts/)
  })
})

test('a skill nobody edited can update when its text cannot be shown', async () => {
  reported = { ...review, edited: false, instructions: null }
  await open(async () => {
    await press('Review skill update')
    assert.match(body().textContent, /The instructions could not be compared/)
    await press('Update to bbbbbbb')
    assert.equal(updates.length, 1)
    assert.deepEqual(updates[0]?.overwriteEdited, [])
  })
})

test('a change waiting for approval blocks the update and says who decides', async () => {
  reported = {
    ...review,
    reviewKey: undefined,
    instructions: undefined,
    problem: { code: 'skill_change_waiting', message: '' },
  }
  await open(async () => {
    await press('Review skill update')
    assert.match(body().textContent, /An administrator decides on it before the update/)
    assert.equal(button('Update to bbbbbbb')?.disabled, true)
  })
})

test('a comparison that could not be read offers only the keep choice', async () => {
  reported = { ...review, instructions: null }
  await open(async () => {
    await press('Review skill update')
    assert.match(body().textContent, /The instructions could not be compared/)
    assert.equal(body().querySelector('[role="checkbox"]'), null)
    assert.equal(button('Update to bbbbbbb')?.disabled, true)
    await press('Keep my version')
    assert.deepEqual(updates, [])
  })
})
