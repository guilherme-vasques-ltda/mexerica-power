// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'

import type { ChangedFileView, TaskChanges } from '../project-workspaces/contract.ts'
import type { ReactNode } from 'react'

const worktreeId = 'comments-worktree'
const conversationId = 'comments-session'
const patch = '@@ -1,2 +1,2 @@\n const a = 1\n-const b = 2\n+const b = 3'
const file: ChangedFileView = {
  path: 'src/app.ts',
  status: 'modified',
  additions: 1,
  deletions: 1,
  patch,
}

function ready(files: ChangedFileView[]): TaskChanges {
  return {
    state: 'ready',
    base: 'abc',
    files,
    omittedFiles: 0,
    truncated: false,
  } as TaskChanges
}

// React reads the DOM it runs in once, on import: its change events need the window first.
const dom = new Window({ url: 'https://comments.test/' })
const browser: Record<string, unknown> = {
  window: Object.assign(dom, {
    api: { projectWorkspace: () => Promise.resolve(ready([file])) },
  }),
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { composerDraftKey } = await import('../../components/agent/panel/composerDrafts.ts')
const { WorkspaceTabContext } = await import('../../hooks/useWorkspaceTab.ts')
const { composeMessageWithCitations } = await import('../citations/citationModel.ts')
const { addCitation, clearCitations, getCitations } = await import('../citations/citationStore.ts')
const { TurnChangesPanel } = await import('./TurnChangesPanel.tsx')

const draftKey = composerDraftKey('team', conversationId)

function Panel({ conversationId: id }: { conversationId?: string | null }): ReactNode {
  const panel = <TurnChangesPanel teamId="team" worktreeId={worktreeId} visible />

  if (!id) return panel

  return (
    <WorkspaceTabContext.Provider
      value={{ conversationId: id, tabId: 'tab', refreshKey: 0, pollTick: 0, isActive: true }}
    >
      {panel}
    </WorkspaceTabContext.Provider>
  )
}

async function render(
  component: ReactNode,
  run: (ui: {
    body: typeof dom.document.body
    click: (label: string) => Promise<void>
  }) => Promise<void>,
  prepare?: () => void,
) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    dom.localStorage.clear()
    prepare?.()
    await act(async () => {
      root.render(component)
      await Promise.resolve()
      await Promise.resolve()
    })
    await run({
      body: dom.document.body,
      click: async (label) => {
        const button = [...dom.document.querySelectorAll('button')].find(
          (item) => item.textContent?.trim() === label || item.getAttribute('aria-label') === label,
        )

        if (!button) throw new Error(`button not found: ${label}`)
        await act(async () => {
          button.click()
          await Promise.resolve()
          await Promise.resolve()
        })
      },
    })
  } finally {
    await act(async () => {
      root.unmount()
      await Promise.resolve()
    })
    container.remove()
  }
}

async function clickRow(row: Element, shiftKey = false) {
  await act(async () => {
    row.dispatchEvent(new dom.MouseEvent('click', { bubbles: true, shiftKey }))
    await Promise.resolve()
  })
}

async function pressKey(target: Element, key: string, extra: KeyboardEventInit = {}) {
  await act(async () => {
    target.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }),
    )
    await Promise.resolve()
  })
}

async function typeComment(body: HTMLElement, text: string) {
  const textarea = body.querySelector(
    '[data-diff-comment-box] textarea',
  ) as HTMLTextAreaElement | null

  assert.ok(textarea)
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  await act(async () => {
    setter?.call(textarea, text)
    textarea.dispatchEvent(new dom.Event('input', { bubbles: true }))
    await Promise.resolve()
  })
}

test('click selects, shift-click extends and submitting adds a diff citation', async () => {
  await render(
    <Panel conversationId={conversationId} />,
    async ({ body, click }) => {
      const context = body.querySelector('[data-line-new="1"][data-side="unified"]') as HTMLElement
      const added = body.querySelector('[data-line-new="2"][data-side="unified"]') as HTMLElement

      assert.ok(context && added)
      assert.equal(added.getAttribute('role'), 'button')
      assert.equal(added.getAttribute('tabindex'), '0')
      assert.equal(added.getAttribute('aria-label'), 'Comment on line 2')

      await clickRow(context)
      assert.equal(body.querySelectorAll('[data-selected="true"]').length, 1)
      await clickRow(added, true)
      assert.equal(body.querySelectorAll('[data-selected="true"]').length, 2)
      assert.ok(body.querySelector('[data-diff-comment-box] textarea'))

      await typeComment(body, 'Use o preço com Pix')
      await click('Add comment')
      const citations = getCitations(draftKey)

      assert.equal(citations.length, 1)
      assert.deepEqual(citations[0].source, {
        kind: 'diff',
        filePath: 'src/app.ts',
        startLine: 1,
        endLine: 2,
        side: 'new',
      })
      assert.equal(citations[0].excerpt, ' const a = 1\n+const b = 3')
      assert.equal(citations[0].comment, 'Use o preço com Pix')
      assert.equal(body.querySelector('[data-diff-comment-box]'), null)
      assert.match(body.textContent ?? '', /1 comment in the message/)
      assert.match(body.textContent ?? '', /They go to the Agent when you send the message\./)
      assert.equal(body.querySelectorAll('[aria-label="Has a comment"]').length, 2)

      const serialized = composeMessageWithCitations(getCitations(draftKey), 'Revise')

      assert.match(serialized, /\[Diff\]/)
      assert.match(serialized, /src\/app\.ts:L1-L2/)
      assert.match(serialized, / const a = 1/)
      assert.match(serialized, /\+const b = 3/)
      assert.match(serialized, /Comment: Use o preço com Pix/)
    },
    () => clearCitations(draftKey),
  )
})

test('shift-click across sides restarts the selection', async () => {
  await render(
    <Panel conversationId={conversationId} />,
    async ({ body }) => {
      const context = body.querySelector('[data-line-new="1"][data-side="unified"]') as HTMLElement
      const removed = body.querySelector('[data-line-old="2"][data-side="unified"]') as HTMLElement

      assert.ok(context && removed)
      await clickRow(context)
      await clickRow(removed, true)
      const selected = [...body.querySelectorAll('[data-selected="true"]')]

      assert.equal(selected.length, 1)
      assert.equal(selected[0].getAttribute('data-line-old'), '2')
      assert.equal(selected[0].getAttribute('data-line-new'), '')
    },
    () => clearCitations(draftKey),
  )
})

test('side-by-side maps left to old lines and right to new lines', async () => {
  await render(
    <Panel conversationId={conversationId} />,
    async ({ body, click }) => {
      await click('Side by side')
      const leftRemoved = body.querySelector('[data-side="left"][data-line-old="2"]') as HTMLElement

      assert.ok(leftRemoved)
      await clickRow(leftRemoved)
      await typeComment(body, 'Lado antigo')
      await click('Add comment')
      let citations = getCitations(draftKey)

      assert.equal(citations.length, 1)
      assert.equal(citations[0].source.kind, 'diff')
      if (citations[0].source.kind === 'diff') {
        assert.equal(citations[0].source.side, 'old')
        assert.equal(citations[0].source.startLine, 2)
        assert.equal(citations[0].source.endLine, 2)
      }
      assert.equal(citations[0].excerpt, '−const b = 2')

      const rightAdded = body.querySelector('[data-side="right"][data-line-new="2"]') as HTMLElement

      assert.ok(rightAdded)
      await clickRow(rightAdded)
      await typeComment(body, 'Lado novo')
      await click('Add comment')
      citations = getCitations(draftKey)
      assert.equal(citations.length, 2)
      assert.equal(citations[1].source.kind, 'diff')
      if (citations[1].source.kind === 'diff') {
        assert.equal(citations[1].source.side, 'new')
        assert.equal(citations[1].source.startLine, 2)
      }
      assert.equal(citations[1].excerpt, '+const b = 3')
      assert.match(body.textContent ?? '', /2 comments in the message/)
    },
    () => clearCitations(draftKey),
  )
})

test('clicking a marked row edits the comment and Remove deletes the citation', async () => {
  await render(
    <Panel conversationId={conversationId} />,
    async ({ body, click }) => {
      const added = body.querySelector('[data-line-new="2"][data-side="unified"]') as HTMLElement

      assert.ok(added)
      assert.ok(added.querySelector('[aria-label="Has a comment"]'))
      await clickRow(added)
      const textarea = body.querySelector('[data-diff-comment-box] textarea') as HTMLTextAreaElement

      assert.ok(textarea)
      assert.equal(textarea.value, 'Primeiro')
      await typeComment(body, 'Atualizado')
      await click('Save')
      assert.equal(getCitations(draftKey).length, 1)
      assert.equal(getCitations(draftKey)[0].comment, 'Atualizado')

      await clickRow(added)
      const reopened = body.querySelector('[data-diff-comment-box] textarea') as HTMLTextAreaElement

      assert.equal(reopened.value, 'Atualizado')
      await click('Remove')
      assert.equal(getCitations(draftKey).length, 0)
      assert.equal(body.querySelector('[data-diff-comment-box]'), null)
      assert.equal(body.querySelector('[aria-label="Has a comment"]'), null)
    },
    () => {
      clearCitations(draftKey)
      addCitation(
        draftKey,
        {
          source: {
            kind: 'diff',
            filePath: 'src/app.ts',
            startLine: 2,
            endLine: 2,
            side: 'new',
          },
          excerpt: '+const b = 3',
          comment: 'Primeiro',
        },
        { id: 'cit-comment-1', now: 1 },
      )
    },
  )
})

test('keyboard selects, Esc cancels and returns focus, Ctrl+Enter submits', async () => {
  await render(
    <Panel conversationId={conversationId} />,
    async ({ body }) => {
      const added = body.querySelector('[data-line-new="2"][data-side="unified"]') as HTMLElement

      assert.ok(added)
      await act(async () => {
        added.focus()
      })
      await pressKey(added, 'Enter')
      assert.ok(body.querySelector('[data-diff-comment-box] textarea'))
      await typeComment(body, 'Por teclado')
      const textarea = body.querySelector('[data-diff-comment-box] textarea') as HTMLElement

      await pressKey(textarea, 'Escape')
      assert.equal(body.querySelector('[data-diff-comment-box]'), null)
      assert.equal(getCitations(draftKey).length, 0)
      assert.equal(body.ownerDocument.activeElement, added)

      await pressKey(added, ' ')
      assert.ok(body.querySelector('[data-diff-comment-box] textarea'))
      await typeComment(body, 'Enviado')
      const second = body.querySelector('[data-diff-comment-box] textarea') as HTMLElement

      await pressKey(second, 'Enter', { ctrlKey: true })
      assert.equal(getCitations(draftKey).length, 1)
      assert.equal(getCitations(draftKey)[0].comment, 'Enviado')
      assert.equal(body.querySelector('[data-diff-comment-box]'), null)
    },
    () => clearCitations(draftKey),
  )
})

test('without a conversation lines are not selectable and a hint explains why', async () => {
  await render(
    <Panel conversationId={null} />,
    async ({ body }) => {
      assert.match(body.textContent ?? '', /Open this panel from a conversation to comment\./)
      const added = body.querySelector('[data-line-new="2"][data-side="unified"]') as HTMLElement

      assert.ok(added)
      assert.equal(added.getAttribute('role'), null)
      assert.equal(added.getAttribute('tabindex'), null)
      assert.equal(added.getAttribute('aria-label'), null)
      await clickRow(added)
      assert.equal(body.querySelector('[data-diff-comment-box]'), null)
      assert.equal(getCitations(draftKey).length, 0)
    },
    () => clearCitations(draftKey),
  )
})
