// The erasers a server adds for a deleted account when MEXERICA_ACCOUNT_FULL_ERASURE is `erase`.
import { accountChats } from './account-chats'
import { accountComputers } from './account-computers'
import { accountCredentials } from './account-credentials'
import { accountRows } from './account-rows'

import type { Domain } from './types'

export const FULL_ACCOUNT_DOMAINS: Domain[] = [
  accountComputers,
  accountCredentials,
  accountRows,
  accountChats,
]

/** Collections those erasers empty only in part: what is left still holds the receipt. */
export const PARTLY_ERASED: Record<string, string> = {
  agent_conversations: 'Conversations of the person’s that other people go on using',
  agent_events: 'Events the person left in conversations other people go on using',
  agent_task_reports: 'Reports in conversations other people go on using',
  agent_todos: 'Todos in conversations other people go on using',
  discord_agent_threads: 'Threads the person opened in shared conversations',
  discord_decisions: 'Decisions the person made in shared conversations',
  lark_agent_threads: 'Threads the person opened in shared conversations',
  permission_grant_proposals: 'Proposals the person made or decided in shared conversations',
  plans: 'Plans the person made or approved in a team',
  slack_agent_threads: 'Threads the person opened in shared conversations',
}

const covered = new Set(
  FULL_ACCOUNT_DOMAINS.flatMap((domain) => domain.collections).filter(
    (name) => !Object.hasOwn(PARTLY_ERASED, name),
  ),
)

/** What an account still waits for once these erasers run. */
export const stillPending = (pending: string[]) => pending.filter((name) => !covered.has(name))
