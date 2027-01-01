// What Slack says about a channel, a person and a message, asked with the account's own token.
import { InboxError } from '../types'

import { asAccount } from './client'
import { memory } from './memory'

import type { InboxAccess, InboxDeps } from '../types'

export type SlackChannel =
  { visible: true; name: string; sharedTeamIds: string[]; external: boolean } | { visible: false }

const CONFIRMED_MS = 2 * 60_000

const channels = memory<SlackChannel>(CONFIRMED_MS, 5000)
const people = memory<{ name: string; display: string }>(10 * 60_000, 5000)
const links = memory<string>(60 * 60_000, 5000)
/** People being asked about now: rows read together wait on one call. */
const asking = new Map<string, Promise<{ name: string; display: string } | undefined>>()

type Shape = Record<string, unknown>

const shape = (value: unknown): Shape =>
  typeof value === 'object' && value !== null ? (value as Shape) : {}
const string = (value: unknown) => (typeof value === 'string' ? value : '')

export function forgetLookups(accountId: string) {
  for (const each of [channels, people, links]) each.forget(`${accountId}:`)
}

/** Whether a Slack Connect channel reaches both workspaces. */
export const sharedWith = (channel: SlackChannel, ...workspaces: string[]) =>
  channel.visible && workspaces.every((each) => channel.sharedTeamIds.includes(each))

/**
 * Whether this account sees the channel as a public one now. Only Slack's own answer says no; a
 * call that did not get through throws and nothing is remembered.
 */
export async function channelOf(
  account: InboxAccess,
  channelId: string,
  deps: InboxDeps,
  /** Ask Slack again even if it was just confirmed: something is about to be written. */
  fresh = false,
): Promise<SlackChannel> {
  const key = `${account.accountId}:${channelId}`
  const now = deps.now?.() ?? Date.now()
  const known = fresh ? undefined : channels.get(key, now)

  if (known) return known
  let found: SlackChannel = { visible: false }

  try {
    const reply = await asAccount(account, 'conversations.info', { channel: channelId }, deps)
    const channel = shape(reply.channel)
    const open =
      channel.is_channel === true &&
      channel.is_private === false &&
      channel.is_im !== true &&
      channel.is_mpim !== true &&
      channel.is_group !== true

    if (open) {
      const shared = Array.isArray(channel.shared_team_ids) ? channel.shared_team_ids : []

      found = {
        visible: true,
        name: string(channel.name),
        sharedTeamIds: shared.filter((id): id is string => typeof id === 'string'),
        external: channel.is_ext_shared === true,
      }
    }
  } catch (error) {
    if (!(error instanceof InboxError && error.kind === 'access')) throw error
  }
  channels.set(key, found, now)

  return found
}

/** A name is a nicety: without it the row still says where and when. */
export async function personOf(account: InboxAccess, userId: string, deps: InboxDeps) {
  const key = `${account.accountId}:${userId}`
  const now = deps.now?.() ?? Date.now()
  const known = people.get(key, now)

  if (known) return known
  let pending = asking.get(key)

  if (!pending) {
    pending = askPerson(account, userId, deps, key, now).finally(() => asking.delete(key))
    asking.set(key, pending)
  }

  return pending
}

async function askPerson(
  account: InboxAccess,
  userId: string,
  deps: InboxDeps,
  key: string,
  now: number,
) {
  try {
    const reply = await asAccount(account, 'users.info', { user: userId }, deps)
    const user = shape(reply.user)
    const profile = shape(user.profile)
    const name = string(profile.real_name) || string(user.real_name) || string(user.name)
    const found = { name, display: string(profile.display_name) || string(user.name) || name }

    people.set(key, found, now)

    return found
  } catch (error) {
    if (error instanceof InboxError && error.kind === 'auth') throw error

    return undefined
  }
}

export async function permalinkOf(
  account: InboxAccess,
  channelId: string,
  ts: string,
  deps: InboxDeps,
): Promise<string> {
  const key = `${account.accountId}:${channelId}:${ts}`
  const now = deps.now?.() ?? Date.now()
  const known = links.get(key, now)

  if (known) return known
  try {
    const params = { channel: channelId, message_ts: ts }
    const reply = await asAccount(account, 'chat.getPermalink', params, deps)
    const link = string(reply.permalink)

    if (link) {
      links.set(key, link, now)

      return link
    }
  } catch (error) {
    if (error instanceof InboxError && error.kind === 'auth') throw error
  }

  return `https://slack.com/archives/${channelId}/p${ts.replace('.', '')}`
}
