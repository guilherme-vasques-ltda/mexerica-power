// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { subscribeTo } from '../../../shared/mexerica/subscribe-to.ts'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { NOW, queryClient } from '../../lib/query/client'
import { runtimeInstancesQuery } from '../../lib/query/runtime'

import { BergaError, openBergaChat } from './client'

// What the rail knows and the Control tower page needs: how to open Computers, the BERGA
// conversation last opened, and whether no computer can run BERGA. Kept per person and team.

let openComputers: (() => void) | undefined
const noComputer = new Set<string>()
const sessions = new Map<string, string>()
const listeners = new Set<() => void>()
let version = 0

const scopeKey = (teamId: string, userId: string) => `${userId}\u0000${teamId}`

function changed() {
  version += 1
  for (const listener of listeners) listener()
}

const subscribe = subscribeTo(listeners)

const useVersion = () => useSyncExternalStore(subscribe, () => version)

/** The rail registers how to open Computers while it is on screen. */
export function useComputersOpener(open: (() => void) | undefined) {
  useEffect(() => {
    if (!open) return
    openComputers = open
    changed()

    return () => {
      if (openComputers !== open) return
      openComputers = undefined
      changed()
    }
  }, [open])
}

export function useBergaShell(teamId: string, userId: string) {
  useVersion()

  return { needsComputer: noComputer.has(scopeKey(teamId, userId)), openComputers }
}

/** The BERGA conversation this window last opened for the person in the team. */
export function useBergaSession(teamId: string, userId: string): string | undefined {
  useVersion()

  return sessions.get(scopeKey(teamId, userId))
}

export function markNeedsComputer(teamId: string, userId: string, needs: boolean) {
  const key = scopeKey(teamId, userId)

  if (noComputer.has(key) === needs) return
  if (needs) noComputer.add(key)
  else noComputer.delete(key)
  changed()
}

export function rememberBergaSession(teamId: string, userId: string, sessionId: string) {
  const key = scopeKey(teamId, userId)

  if (sessions.get(key) === sessionId) return
  sessions.set(key, sessionId)
  changed()
}

export type ChatOutcome = 'opened' | 'needs-computer' | 'failed' | 'stale'

const runtimeRequired = (error: unknown): error is BergaError =>
  error instanceof BergaError && error.status === 409

async function retryWhileComputerConnects(
  teamId: string,
  userId: string,
  refused: BergaError,
  live: () => boolean,
): Promise<string | undefined> {
  if (refused.code !== 'berga_runtime_required') throw refused
  const instances = await queryClient.fetchQuery({ ...runtimeInstancesQuery(teamId), ...NOW })

  if (!live()) return
  const eligible = instances.filter(
    ({ status, provider, local }) =>
      status === 'active' &&
      provider !== 'mexerica-engine' &&
      local !== undefined &&
      local.signedIn !== false &&
      !local.modelOff &&
      (!local.shared || (local.addedBy?.userId ?? local.ownerUserId) === userId),
  )

  // A computer can come back between the refusal and the team catalog read.
  if (eligible.some(({ local }) => local?.online === true)) return openBergaChat(teamId, locale)
  if (!eligible.some(({ local }) => local?.online === false)) throw refused
  markNeedsComputer(teamId, userId, false)
  const notice = toast.info(t('Waiting for the computer to come back online'))

  try {
    // The server can still be catching up to the computer's presence on the first retry.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1_000))
      if (!live()) return
      try {
        return await openBergaChat(teamId, locale)
      } catch (error) {
        if (!runtimeRequired(error)) throw error
      }
    }
    if (live()) toast.info(t('Computer is offline.'), t('Try again.'))
  } finally {
    toast.close(notice)
  }
}

/**
 * Opens the person's BERGA conversation. A reply that arrives after the team or account changed,
 * or after the control that asked went away, is dropped: it would open someone else's chat.
 */
export function useOpenBergaChat(
  teamId: string,
  userId: string,
  onSession: (sessionId: string) => void,
) {
  const [pending, setPending] = useState(false)
  const current = useRef<string | null>(scopeKey(teamId, userId))

  useEffect(() => {
    current.current = scopeKey(teamId, userId)

    return () => {
      current.current = null
    }
  }, [teamId, userId])

  const open = useCallback(async (): Promise<ChatOutcome> => {
    const asked = scopeKey(teamId, userId)
    const live = () => current.current === asked

    setPending(true)
    try {
      const sessionId = await openBergaChat(teamId, locale).catch((error: unknown) => {
        if (!live()) return
        if (!runtimeRequired(error)) throw error

        return retryWhileComputerConnects(teamId, userId, error, live)
      })

      if (!live()) return 'stale'
      if (!sessionId) return 'failed'
      markNeedsComputer(teamId, userId, false)
      rememberBergaSession(teamId, userId, sessionId)
      // BERGA's chat is a Bot's: the list shows Bots with it selected, not the Inbox or Tasks.
      setSidebarMode(teamId, 0)
      onSession(sessionId)

      return 'opened'
    } catch (error) {
      if (!live()) return 'stale'
      if (runtimeRequired(error)) {
        markNeedsComputer(teamId, userId, true)

        return 'needs-computer'
      }
      toast.apiError(t('Could not open Berga'), error)

      return 'failed'
    } finally {
      if (live()) setPending(false)
    }
  }, [teamId, userId, onSession])

  return { open, pending }
}
