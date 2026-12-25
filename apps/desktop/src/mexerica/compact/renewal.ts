// MEP-1981: an AI with no known way to compact is restarted only after the person says yes, in the chat it is about.
import { useSyncExternalStore } from 'react'

type Question = { names: string[]; answer: (yes: boolean) => void }

const questions = new Map<string, Question>()
const listeners = new Set<() => void>()
const changed = () => {
  for (const listener of listeners) listener()
}

/** Resolves once the person answers; `names` are the Bots of a group. */
export const askToRenew = (sessionId: string, names: string[]) =>
  new Promise<boolean>((resolve) => {
    questions.set(sessionId, {
      names,
      answer: (yes) => {
        questions.delete(sessionId)
        changed()
        resolve(yes)
      },
    })
    changed()
  })

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export const pendingRenewal = (sessionId: string) => questions.get(sessionId)

export const useRenewalQuestion = (sessionId?: string) =>
  useSyncExternalStore(
    subscribe,
    () => (sessionId ? questions.get(sessionId) : undefined),
    () => undefined,
  )
