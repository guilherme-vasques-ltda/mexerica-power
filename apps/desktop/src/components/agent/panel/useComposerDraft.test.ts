// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { ComposerState } from './useComposerState'

// Effects run as the hook mounts, and refs are plain objects: one mount is all this covers.
mock.module('react', {
  namedExports: {
    useEffect: (effect: () => void) => {
      effect()
    },
    useLayoutEffect: (effect: () => void) => {
      effect()
    },
    useSyncExternalStore: (_listen: unknown, snapshot: () => unknown) => snapshot(),
    useRef: <T>(current: T) => ({ current }),
  },
})
mock.module('./composerSerialize.ts', {
  namedExports: {
    restoreEditorText: () => {},
    insertMentionIntoEditor: (
      editor: { inserted: string[] },
      link: string,
      options: { appendToEnd: boolean },
    ) => {
      assert.equal(options.appendToEnd, true)
      editor.inserted.push(link)
    },
  },
})
mock.module('./attachments.ts', { namedExports: { isImageAttachmentPath: () => false } })

const items = new Map<string, string>()

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  },
})
Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() })
Object.assign(globalThis.window, {
  setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args).unref(),
  clearTimeout,
})

const { claimComposerDrafts, loadComposerDraft } = await import('./composerDrafts.ts')
const { useComposerDraft } = await import('./useComposerDraft.ts')

test('a reload right after an edit keeps that edit, not the draft saved before it', () => {
  let text = ''
  const editListenerRef: { current: (() => void) | null } = { current: null }
  const state = {
    editListenerRef,
    filePaths: [],
    deferredPreviewPaths: [],
    folderPaths: new Set<string>(),
    readText: () => text,
    ref: { current: {} },
    restoreAttachments: () => {},
    setFolderPaths: () => {},
    syncEmpty: () => {},
  } as unknown as ComposerState

  claimComposerDrafts('user')
  useComposerDraft(state, 'team:session')
  text = '/e2e'
  editListenerRef.current!()
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(loadComposerDraft('team:session')?.text, '/e2e')

  // Cleared, then the page goes away before the save delay is up.
  text = ''
  editListenerRef.current!()
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(loadComposerDraft('team:session'), null)
})

test('prepared links stay with the authorized draft and do not repeat existing links', async () => {
  const { queueDraftLinks, takeDraftLinks } =
    await import('../../../mexerica/draft-links/pendingLinks.ts')
  const first = 'https://web.mexerica.app/first'
  const second = 'https://web.mexerica.app/second'
  const inserted: string[] = []

  Object.assign(window, {
    requestAnimationFrame: (callback: () => void) => {
      callback()

      return 1
    },
    cancelAnimationFrame: () => {},
  })
  const state = {
    editListenerRef: { current: null },
    filePaths: [],
    deferredPreviewPaths: [],
    folderPaths: new Set<string>(),
    readText: () => `Existing draft ${first}`,
    ref: { current: { inserted } },
    restoreAttachments: () => {},
    setFolderPaths: () => {},
    syncEmpty: () => {},
  } as unknown as ComposerState

  claimComposerDrafts('user')
  queueDraftLinks('user', 'team:session', [first, second, second])
  useComposerDraft(state, 'team:elsewhere')
  assert.deepEqual(inserted, [])
  useComposerDraft(state, 'team:session')
  assert.deepEqual(inserted, [second])
  assert.deepEqual(takeDraftLinks('team:session'), [])

  queueDraftLinks('user', 'team:session', [second])
  useComposerDraft(state, undefined, 'team:session')
  assert.deepEqual(takeDraftLinks('team:session'), [])

  queueDraftLinks('user', 'team:session', [second])
  claimComposerDrafts('another-user')
  assert.equal(queueDraftLinks('user', 'team:session', [second]), false)
  assert.deepEqual(takeDraftLinks('team:session'), [])
})
