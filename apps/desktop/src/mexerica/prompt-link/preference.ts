// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const PROMPT_LINK_ENABLED_KEY = 'mexerica.promptLink.enabled'

const listeners = new Set<() => void>()

export function readPromptLinkEnabled(): boolean {
  return readLocalStorage(PROMPT_LINK_ENABLED_KEY) !== 'off'
}

export function setPromptLinkEnabled(enabled: boolean): void {
  writeLocalStorage(PROMPT_LINK_ENABLED_KEY, enabled ? 'on' : 'off')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === PROMPT_LINK_ENABLED_KEY) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** Local switch for ready-to-send request links: on unless this device turned it off. */
export function usePromptLinkEnabled(): boolean {
  return useSyncExternalStore(subscribe, readPromptLinkEnabled, () => true)
}

/** Drops the new context fields when the switch is off; the basic link keeps working. */
export function promptLinkPayload<T extends Record<string, unknown>>(payload: T): T {
  if (readPromptLinkEnabled()) return payload
  const {
    projectId: _projectId,
    groupId: _groupId,
    repo: _repo,
    pr: _pr,
    title: _title,
    ...basic
  } = payload

  return basic as T
}
