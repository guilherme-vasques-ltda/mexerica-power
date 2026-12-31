import {
  composerDraftKey,
  composerDraftStorageChanged,
} from '../../components/agent/panel/composerDrafts'

import type { TodoistDraftDestination } from './draft-destination'

export function draftSpot(
  editor: HTMLDivElement,
  scope: TodoistDraftDestination,
  node: Text,
  start: number,
  token: string,
) {
  if (!editor.contains(node) || start < 0 || node.data.slice(start, start + token.length) !== token)
    return null

  let changed = false
  const observer = new MutationObserver(() => {
    changed = true
  })
  const key = composerDraftKey(scope.teamId, scope.channelId)
  const onStorage = (event: StorageEvent) => {
    if (composerDraftStorageChanged(event, key)) changed = true
  }

  observer.observe(editor, { childList: true, subtree: true, characterData: true })
  window.addEventListener('storage', onStorage)

  function valid() {
    if (observer.takeRecords().length) changed = true

    return !changed && editor.isConnected && editor.contains(node)
  }

  function restore(text?: string) {
    const same = valid()

    editor.focus({ preventScroll: true })
    if (!same) return false
    const end = start + token.length

    if (text !== undefined) node.replaceData(start, token.length, text)
    const selection = window.getSelection()

    selection?.collapse(node, text === undefined ? end : start + text.length)

    return true
  }

  return {
    valid,
    restore,
    dispose: () => {
      changed = true
      observer.disconnect()
      window.removeEventListener('storage', onStorage)
    },
  }
}
