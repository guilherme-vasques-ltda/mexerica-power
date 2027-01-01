// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { act } from 'react'

import { record, renderUi, status } from './ui-test-fixtures.tsx'

const setId = '0b9c2d4e-1f3a-4b5c-8d6e-7f8a9b0c1d2e'
const clean = { ...status, dirty: false, staged: 0, modified: 0, untracked: 0, ahead: 0, behind: 0 }
const one = { ...record, id: 'one', sourceRoot: '/projects/shop', createdAt: 3 }
const two = {
  ...record,
  id: 'two',
  sourceRoot: '/projects/blog',
  worktreeRoot: '/w/blog',
  createdAt: 2,
}
const api = { ...record, id: 'm1', sourceRoot: '/projects/api', setId, createdAt: 1 }
const site = { ...record, id: 'm2', sourceRoot: '/projects/site', setId, createdAt: 1 }
const set = { id: setId, members: [api, site], root: '/w/set', createdAt: 1 }
const closed = {
  ...record,
  id: 'old',
  sourceRoot: '/projects/old',
  state: 'closed' as const,
  createdAt: 0,
}

type Pending = Record<string, (value: { bytes: number | null }) => void>

function backend(records: unknown[], opts: { statuses?: Record<string, unknown> } = {}) {
  const calls: [string, unknown][] = []
  const pending: Pending = {}
  const request = (channel: string, _team: string, input: unknown) => {
    calls.push([channel, input])
    const id = (input as { id?: string; setId?: string } | null)?.id
    const group = (input as { setId?: string } | null)?.setId

    if (channel === 'project-workspaces:copies') return Promise.resolve(records)
    if (channel === 'project-workspaces:sets') return Promise.resolve([set])
    if (channel === 'project-workspaces:status')
      return Promise.resolve(opts.statuses?.[id!] ?? { ...clean, id })
    if (channel === 'project-workspaces:set-status')
      return Promise.resolve({
        set,
        members: [api, site].map((m) => ({
          id: m.id,
          status: { ...clean, id: m.id },
          closed: false,
        })),
      })
    if (channel === 'project-workspaces:usage')
      return new Promise((resolve) => {
        pending[group ?? id!] = resolve as Pending[string]
      })

    return Promise.resolve(true)
  }

  return { calls, pending, request }
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

async function mount(
  records: unknown[],
  run: (
    ui: Parameters<Parameters<typeof renderUi>[1]>[0] & ReturnType<typeof backend>,
  ) => Promise<void>,
  opts: { active?: boolean; statuses?: Record<string, unknown> } = {},
) {
  const fake = backend(records, opts)

  await renderUi(
    async () => {
      const { IsolatedCopiesSection } = await import('./IsolatedCopiesSection.tsx')

      return (
        <IsolatedCopiesSection
          teamId={`team-${String(Math.random())}`}
          onOpenConversation={() => {}}
          advice={(counts) => <p>Review pair {counts.join('/')}</p>}
          isActive={() => Promise.resolve(opts.active === true)}
        />
      )
    },
    async (ui) => {
      await settle()
      await run({ ...ui, ...fake })
    },
    fake.request,
  )
}

test('lists the folders before any size arrives, and each size lands on its own', async () => {
  await mount([one, two], async ({ body, pending }) => {
    assert.match(body.textContent, /shop/)
    assert.match(body.textContent, /blog/)
    assert.equal(body.textContent.match(/Calculating size…/g)?.length, 2)
    await act(async () => {
      pending.one({ bytes: 2048 })
      await Promise.resolve()
    })
    await settle()
    assert.match(body.textContent, /2(\.0)? KB|2 KB|2\.0 kB/i)
    assert.equal(body.textContent.match(/Calculating size…/g)?.length, 1)
  })
})

test('an unavailable size is never shown as zero', async () => {
  await mount([one], async ({ body, pending }) => {
    await act(async () => {
      pending.one({ bytes: null })
      await Promise.resolve()
    })
    await settle()
    assert.match(body.textContent, /Size unavailable/)
    assert.doesNotMatch(body.textContent, /\b0 (B|bytes)\b/)
  })
})

const changing = [
  'project-workspaces:action',
  'project-workspaces:set-action',
  'project-workspace-sets:',
]

const mutates = (calls: [string, unknown][]) =>
  calls.filter(
    ([channel, input]) =>
      changing.some((name) => channel.startsWith(name)) &&
      (channel !== 'project-workspaces:action' ||
        (input as { action: string }).action !== 'folder'),
  )

test('a multi-repository copy is one row with a member count and no size', async () => {
  await mount([api, site], async ({ body, calls }) => {
    assert.equal(body.querySelectorAll('li').length, 1)
    assert.match(body.textContent, /api, site/)
    assert.match(body.textContent, /2 projects/)
    assert.equal(calls.filter(([c]) => c === 'project-workspaces:usage').length, 0)
    assert.doesNotMatch(body.textContent, /Open folder/)
  })
})

test('the central only lists, inspects and opens: no button can remove anything', async () => {
  await mount([closed, one, api, site], async ({ body, calls }) => {
    const labels = [...body.querySelectorAll('button')].map((item) => item.textContent?.trim())

    for (const label of labels)
      assert.doesNotMatch(label ?? '', /Delete|Discard|Finish|Remove|branch/i)
    assert.doesNotMatch(body.textContent, /projects\/old/)
    assert.equal(mutates(calls).length, 0)
    assert.equal(calls.filter(([c]) => c === 'project-workspaces:list').length, 0)
  })
})

test('open folder asks only to open it', async () => {
  await mount([one], async ({ click, calls }) => {
    await click('Open folder')
    await settle()
    assert.deepEqual(
      calls.find(([c]) => c === 'project-workspaces:action'),
      ['project-workspaces:action', { id: 'one', action: 'folder' }],
    )
    assert.equal(mutates(calls).length, 0)
  })
})

test('a copy a Bot is working in is marked in use', async () => {
  await mount(
    [one],
    async ({ body }) => {
      assert.match(body.textContent, /In use/)
    },
    { active: true },
  )
})

test('shows what is pending in the folder', async () => {
  await mount(
    [one],
    async ({ body }) => {
      assert.match(body.textContent, /3 files changed/)
      assert.match(body.textContent, /2 changes ready to add/)
    },
    { statuses: { one: { ...clean, id: 'one', modified: 3, ahead: 2 } } },
  )
})

test('compares only matching ready copies side by side and can show all again', async () => {
  const earlier = {
    ...one,
    id: 'earlier',
    worktreeRoot: '/worktrees/earlier',
    workspacePath: '/worktrees/earlier/apps/site',
    createdAt: 1,
  }
  const otherOrigin = { ...one, id: 'other-origin', sourceRoot: '/projects/elsewhere' }
  const plan = { ...one, id: 'plan', forPlan: true }
  const missing = { ...one, id: 'missing', state: 'missing' as const }

  await mount(
    [one, earlier, otherOrigin, plan, missing, closed, api, site],
    async ({ body, click }) => {
      assert.match(body.textContent, /Compare versions/)
      assert.equal(body.querySelectorAll('li').length, 6)
      await click('Compare versions')
      assert.equal(body.querySelectorAll('li').length, 2)
      assert.match(body.textContent, /Compare versions|Show all/)
      assert.ok(body.querySelector('.md\\:grid-cols-2'))
      await click('Show all')
      assert.equal(body.querySelectorAll('li').length, 6)
    },
  )
})

test('unknown comparison counts never say the copy is up to date', async () => {
  await mount(
    [one],
    async ({ body }) => {
      assert.match(body.textContent, /Status unavailable/)
      assert.doesNotMatch(body.textContent, /Everything is up to date/)
    },
    { statuses: { one: { ...clean, id: 'one', ahead: null } } },
  )
})

test('a finished copy is not listed', async () => {
  await mount([closed], async ({ body }) => {
    assert.doesNotMatch(body.textContent, /projects\/old|\bold\b/)
    assert.match(body.textContent, /No isolated copies/)
  })
})

test('only an available pair offers advice and shows a changed source', async () => {
  const other = { ...one, id: 'other' }

  await mount(
    [one, other],
    async ({ body, click }) => {
      await click('Compare versions')
      assert.match(body.textContent, /Review pair 0\/0/)
      assert.match(body.textContent, /original has changed/)
    },
    { statuses: { one: { ...clean, baseTip: 'newer' } } },
  )
  await mount(
    [one, other],
    async ({ body, click }) => {
      await click('Compare versions')
      assert.doesNotMatch(body.textContent, /Review pair/)
    },
    { statuses: { other: { ...clean, missing: true } } },
  )
})
