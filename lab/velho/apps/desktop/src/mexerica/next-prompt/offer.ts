import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n/index.ts'
import { announce } from '../a11y/announce'

import { useShowsNextPrompt } from './preference'

export type NextPromptOffer = { scope: string; id: string; text: string }

const dismissed = new Map<string, string>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function selectNextPrompt(
  scope: string | undefined,
  id: string | undefined,
  value: string | null | undefined,
  show: boolean,
  dismissedId?: string,
): NextPromptOffer | null {
  if (!scope || !show || !value || value.length > 2000) return null
  const text = value.trim()
  const key = id ?? text

  return text && key !== dismissedId ? { scope, id: key, text } : null
}

export function useNextPromptOffer(
  scope: string | undefined,
  id: string | undefined,
  value: string | null | undefined,
) {
  const show = useShowsNextPrompt()
  const { key, dismissedId } = useDismissedNextPrompt(scope)

  return selectNextPrompt(key, id, value, show, dismissedId)
}

/** Also checked before requesting Bot replies, even if the model or instructions change. */
export function useDismissedNextPrompt(scope: string | undefined) {
  const account = useCurrentUser()?.id
  const key = scope ? JSON.stringify([account, scope]) : undefined
  const dismissedId = useSyncExternalStore(
    subscribe,
    () => (key ? dismissed.get(key) : undefined),
    () => undefined,
  )

  return { key, dismissedId }
}

export function sameNextPrompt(a: NextPromptOffer | null, b: NextPromptOffer | null): boolean {
  return a !== null && b !== null && a.scope === b.scope && a.id === b.id && a.text === b.text
}

export function dismissNextPrompt(offer: NextPromptOffer) {
  dismissed.delete(offer.scope)
  dismissed.set(offer.scope, offer.id)
  const oldest = dismissed.keys().next().value

  if (dismissed.size > 100 && oldest) dismissed.delete(oldest)
  for (const listener of listeners) listener()
}

export function canInsertNextPrompt(
  draft: string,
  attachments: number,
  blocked: boolean,
  composing: boolean,
) {
  return draft.length === 0 && attachments === 0 && !blocked && !composing
}

export function useNextPromptActions(offer: NextPromptOffer | null, available: () => boolean) {
  const current = useRef<null | { offer: NextPromptOffer | null; available: () => boolean }>(null)

  useLayoutEffect(() => {
    current.current = { offer, available }

    return () => {
      current.current = null
    }
  })

  return (expected: NextPromptOffer, insert?: (text: string) => void): boolean => {
    const live = current.current

    if (
      !live ||
      !sameNextPrompt(live.offer, expected) ||
      !live.available() ||
      dismissed.get(expected.scope) === expected.id
    )
      return false
    insert?.(expected.text)
    dismissNextPrompt(expected)
    announce(insert ? t('Suggestion inserted.') : t('Suggestion dismissed.'))

    return true
  }
}
