import { call } from './client'

import type {
  SlackChannelBot,
  SlackChannelMapping,
  SlackChannelOption,
  SlackConnectionStatus,
  SlackInstallation,
  SlackUserMapping,
} from '../../shared/types/messaging.ts'
import type { OAuthStart } from './oauth-bindings'

/** The team's connected channels, and the viewer's own Bots they may bring into one. */
export async function listSlackChannelMappings(
  teamId: string,
): Promise<{ mappings: SlackChannelMapping[]; myBots: SlackChannelBot[] }> {
  const data = await call<{ mappings?: SlackChannelMapping[]; myBots?: SlackChannelBot[] }>(
    'GET',
    `/slack/mappings?teamId=${encodeURIComponent(teamId)}`,
  )

  return { mappings: data.mappings ?? [], myBots: data.myBots ?? [] }
}

/** Brings one of the viewer's Bots into a connected channel, or takes it out. */
export async function setSlackChannelBot(
  teamId: string,
  channel: { slackWorkspaceId: string; slackChannelId: string },
  botSessionId: string,
  answers: boolean,
): Promise<SlackChannelBot[]> {
  const path = `/slack/mappings/${channel.slackWorkspaceId}/${channel.slackChannelId}/bots`
  const data = await call<{ bots: SlackChannelBot[] }>(
    answers ? 'POST' : 'DELETE',
    answers
      ? path
      : `${path}/${encodeURIComponent(botSessionId)}?teamId=${encodeURIComponent(teamId)}`,
    answers ? { teamId, botSessionId } : undefined,
    { retry: false },
  )

  return data.bots
}

export async function getSlackConnectionStatus(teamId: string): Promise<SlackConnectionStatus> {
  return call<SlackConnectionStatus>('GET', `/teams/${teamId}/slack-installations/status`)
}

export async function getSlackInstallation(
  teamId: string,
): Promise<{ installation: SlackInstallation | null; oauthAvailable: boolean }> {
  return call<{ installation: SlackInstallation | null; oauthAvailable: boolean }>(
    'GET',
    `/teams/${teamId}/slack-installations`,
  )
}

export async function startSlackOAuth(teamId: string): Promise<OAuthStart> {
  return call<OAuthStart>(
    'POST',
    `/teams/${teamId}/slack-installations/start-oauth`,
    {},
    { retry: false },
  )
}

export async function cancelSlackOAuth(teamId: string, state: string): Promise<void> {
  await call<void>(
    'DELETE',
    `/teams/${teamId}/slack-installations/start-oauth/${encodeURIComponent(state)}`,
    undefined,
    { retry: false },
  )
}

export async function disconnectSlack(teamId: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/slack-installations`, undefined, { retry: false })
}

export async function listSlackChannels(
  teamId: string,
): Promise<{ slackWorkspaceId: string | null; channels: SlackChannelOption[] }> {
  return call<{ slackWorkspaceId: string | null; channels: SlackChannelOption[] }>(
    'GET',
    `/teams/${teamId}/slack-installations/channels`,
  )
}

export async function getMySlackUserMapping(teamId: string): Promise<SlackUserMapping | null> {
  const data = await call<{ mapping: SlackUserMapping | null }>(
    'GET',
    `/slack/user-mappings/me?teamId=${encodeURIComponent(teamId)}`,
  )

  return data.mapping ?? null
}

export async function upsertSlackChannelMapping(
  teamId: string,
  input: { slackWorkspaceId: string; slackChannelId: string; enabled?: boolean },
): Promise<SlackChannelMapping> {
  const data = await call<{ mapping: SlackChannelMapping }>(
    'PUT',
    '/slack/mappings',
    { teamId, ...input },
    { retry: false },
  )

  return data.mapping
}

export async function deleteSlackChannelMapping(
  teamId: string,
  slackWorkspaceId: string,
  slackChannelId: string,
): Promise<void> {
  await call<void>(
    'DELETE',
    `/slack/mappings/${slackWorkspaceId}/${slackChannelId}?teamId=${encodeURIComponent(teamId)}`,
    undefined,
    { retry: false },
  )
}
