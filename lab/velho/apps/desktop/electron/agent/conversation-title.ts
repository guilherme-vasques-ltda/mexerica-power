// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isMexeriquinha } from '../../src/mexerica/mexeriquinhas.ts'
import { call } from '../atlas/client.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { supportsBotRoles } from '../mexerica/bot-faces.ts'
import { agentAccount, callJson, teamQuery } from './http.ts'

export async function renameConversation(
  sessionId: string,
  title: string,
  teamId?: string,
): Promise<{ title: string }> {
  return callJson(
    'PATCH',
    `/agent/conversations/${encodeURIComponent(sessionId)}/title${teamQuery(teamId)}`,
    { title },
  )
}

/**
 * `avatar` is a bot-avatar name such as `05-rembrandt`; null returns to the derived one.
 * `background` is the tint it sits on (`none` clears it); left out, it stays.
 */
export async function setConversationAvatar(
  sessionId: string,
  avatar: string | null,
  teamId?: string,
  background?: string,
): Promise<{ avatar: string | null; background?: string }> {
  const account = await agentAccount()

  if (isMexeriquinha(avatar) && !(await supportsBotRoles(account)))
    throw buildAtlasError('This server has not enabled Bot roles.', 'bot_roles_unavailable')

  return callJson(
    'PATCH',
    `/agent/conversations/${encodeURIComponent(sessionId)}/avatar${teamQuery(teamId)}`,
    background ? { avatar, background } : { avatar },
    undefined,
    account,
  )
}

export async function setSuggestedBotFace(sessionId: string, avatar: string, teamId: string) {
  const account = await agentAccount()

  if (await supportsBotRoles(account))
    await callJson(
      'PATCH',
      `/agent/conversations/${encodeURIComponent(sessionId)}/avatar${teamQuery(teamId)}`,
      { avatar },
      undefined,
      account,
    )
}

/** The owner rewrites a Bot's standing instructions; empty clears them. */
export async function setBotInstructions(
  sessionId: string,
  instructions: string,
  teamId?: string,
): Promise<{ instructions: string }> {
  return callJson(
    'PATCH',
    `/agent/conversations/${encodeURIComponent(sessionId)}/instructions${teamQuery(teamId)}`,
    { instructions },
  )
}

/** Uploads an already-cropped photo as a Bot's face (the backend re-encodes it). */
export async function uploadConversationAvatar(
  sessionId: string,
  image: Uint8Array,
  teamId?: string,
): Promise<{ avatar: string }> {
  return call(
    'PUT',
    `/agent/conversations/${encodeURIComponent(sessionId)}/avatar/image${teamQuery(teamId)}`,
    image,
    { retry: false },
  )
}

export function setGroupPhoto(
  sessionId: string,
  image: Uint8Array | null,
  teamId: string,
): Promise<{ groupPhoto: string | null }> {
  const path = `/agent/conversations/${encodeURIComponent(sessionId)}/group-photo${teamQuery(teamId)}`

  return image ? call('PUT', path, image, { retry: false }) : call('DELETE', path)
}
