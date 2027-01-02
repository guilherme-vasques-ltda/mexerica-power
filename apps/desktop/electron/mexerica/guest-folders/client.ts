import {
  guestFoldersPath,
  parseGuest,
  parseGuestFolder,
} from '../../../shared/mexerica/guest-folders.ts'
import { AtlasHttpError, callJson } from '../../agent/http.ts'

import type { GuestChange, GuestInvite } from '../../../shared/mexerica/guest-folders.ts'

const TIMEOUT_MS = 10_000

type Send = typeof callJson<unknown>

const conversationPath = (teamId: string, sessionId: string, rest = '') =>
  guestFoldersPath(teamId, `/${encodeURIComponent(sessionId)}${rest}`)

const guestPath = (teamId: string, sessionId: string, guestId: string) =>
  conversationPath(teamId, sessionId, `/guests/${encodeURIComponent(guestId)}`)

function withLink(value: unknown) {
  const { guest, url } = value as { guest?: unknown; url?: unknown }

  return { guest: parseGuest(guest), ...(typeof url === 'string' ? { url } : {}) }
}

/** An older server and the feature switched off both answer 404: nothing is offered. */
export async function guestFoldersOffered(teamId: string, send: Send = callJson) {
  try {
    const path = guestFoldersPath(teamId, '/capabilities')
    const features = (await send('GET', path, undefined, TIMEOUT_MS)) as { guestFolders?: unknown }

    return features?.guestFolders === 1
  } catch (error) {
    if (error instanceof AtlasHttpError && error.status === 404) return false
    throw error
  }
}

export const guestFolder = async (teamId: string, sessionId: string, send: Send = callJson) =>
  parseGuestFolder(await send('GET', conversationPath(teamId, sessionId), undefined, TIMEOUT_MS))

export async function inviteGuest(
  teamId: string,
  sessionId: string,
  invite: GuestInvite,
  send: Send = callJson,
) {
  const path = conversationPath(teamId, sessionId, '/guests')
  const answer = withLink(await send('POST', path, invite, TIMEOUT_MS))

  if (!answer.url) throw new Error('Unreadable invitation')

  return { guest: answer.guest, url: answer.url }
}

export const updateGuest = async (
  teamId: string,
  sessionId: string,
  guestId: string,
  change: GuestChange,
  send: Send = callJson,
) => withLink(await send('PATCH', guestPath(teamId, sessionId, guestId), change, TIMEOUT_MS))

export async function revokeGuest(
  teamId: string,
  sessionId: string,
  guestId: string,
  send: Send = callJson,
) {
  await send('DELETE', guestPath(teamId, sessionId, guestId), undefined, TIMEOUT_MS)
}

export const guestFolderChannels = {
  'mexerica:guestFoldersOffered': (_event: unknown, teamId: string) => guestFoldersOffered(teamId),
  'mexerica:guestFolder': (_event: unknown, teamId: string, sessionId: string) =>
    guestFolder(teamId, sessionId),
  'mexerica:inviteGuest': (
    _event: unknown,
    teamId: string,
    sessionId: string,
    invite: GuestInvite,
  ) => inviteGuest(teamId, sessionId, invite),
  'mexerica:updateGuest': (
    _event: unknown,
    teamId: string,
    sessionId: string,
    guestId: string,
    change: GuestChange,
  ) => updateGuest(teamId, sessionId, guestId, change),
  'mexerica:revokeGuest': (_event: unknown, teamId: string, sessionId: string, guestId: string) =>
    revokeGuest(teamId, sessionId, guestId),
}
