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

    if (channel === 'project-workspaces:list') return Promise.resolve(records)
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

test('a multi-repository copy is one row and is measured and deleted as a set', async () => {
  await mount([api, site], async ({ body, click, calls, pending }) => {
    assert.equal(body.querySelectorAll('li').length, 1)
    assert.match(body.textContent, /api, site/)
    assert.ok(
      calls.some(
        ([c, i]) => c === 'project-workspaces:usage' && (i as { setId?: string }).setId === setId,
      ),
    )
    assert.equal(calls.filter(([c]) => c === 'project-workspaces:usage').length, 1)
    pending[setId]({ bytes: 10 })
    await settle()
    await click('Delete folder')
    assert.ok(
      calls.some(
        ([c, i]) =>
          c === 'project-workspaces:set-action' && (i as { action: string }).action === 'discard',
      ),
    )
    assert.equal(calls.filter(([c]) => c === 'project-workspaces:action').length, 0)
  })
})

test('delete folder uses the existing discard action and the row is refreshed after', async () => {
  await mount([one], async ({ click, calls }) => {
    const before = calls.filter(([c]) => c === 'project-workspaces:status').length

    await click('Delete folder')
    await settle()
    assert.deepEqual(
      calls.find(([c]) => c === 'project-workspaces:action'),
      ['project-workspaces:action', { id: 'one', action: 'discard' }],
    )
    assert.ok(calls.filter(([c]) => c === 'project-workspaces:status').length > before)
  })
})

test('a copy a Bot is working in is marked in use and cannot be deleted', async () => {
  await mount(
    [one],
    async ({ body }) => {
      assert.match(body.textContent, /In use/)
      const button = [...body.querySelectorAll('button')].find(
        (item) => item.textContent?.trim() === 'Delete folder',
      )!

      assert.equal(button.disabled, true)
      assert.match(body.textContent, /Wait for it to finish/)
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

test('a finished copy with its branch still there only offers deleting the branch, with no size', async () => {
  await mount(
    [closed, one],
    async ({ body, click, calls }) => {
      assert.match(body.textContent, /Finished\. Its branch is still there/)
      assert.ok(
        !calls.some(
          ([c, i]) => c === 'project-workspaces:usage' && (i as { id: string }).id === 'old',
        ),
      )
      await click('Delete finished branch')
      assert.ok(
        calls.some(
          ([c, i]) =>
            c === 'project-workspaces:action' &&
            (i as { action: string }).action === 'delete-branch',
        ),
      )
    },
    { statuses: { old: { ...clean, id: 'old', missing: true, branchKept: true } } },
  )
})

test('a finished copy without a kept branch is not listed', async () => {
  await mount([closed], async ({ body }) => {
    assert.doesNotMatch(body.textContent, /projects\/old|\bold\b/)
    assert.match(body.textContent, /No isolated copies/)
  })
})
