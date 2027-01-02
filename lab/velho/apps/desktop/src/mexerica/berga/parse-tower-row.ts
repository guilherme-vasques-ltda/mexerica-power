import { isRaw, list, present, text } from './parse-raw.ts'

import type { Raw } from './parse-raw.ts'
import type { TowerItem, TowerPullRequest } from './types.ts'

// What a newer server adds to a tower row: who asked, the owner's project and pull requests.
// Each is dropped, not guessed, when it is malformed; links must be https.

const httpsUrl = (value: unknown) => {
  const url = text(value)

  return url && /^https:\/\//i.test(url) ? url : undefined
}

function parseRequester(value: unknown): TowerItem['requester'] {
  if (!isRaw(value)) return
  const userId = text(value.userId)
  const name = text(value.name)?.trim()

  if (!userId || !name) return
  const avatarUrl = httpsUrl(value.avatarUrl)

  return { userId, name, ...(avatarUrl ? { avatarUrl } : {}) }
}

export function parseProject(value: unknown): TowerItem['project'] {
  if (!isRaw(value)) return
  const id = text(value.id)
  const name = text(value.name)?.trim()

  return id && name ? { id, name } : undefined
}

function parsePullRequest(raw: Raw): TowerPullRequest | null {
  const number = raw.number
  const state = (['open', 'merged', 'closed'] as const).find((value) => value === raw.state)
  const url = httpsUrl(raw.url)

  if (typeof number !== 'number' || !Number.isInteger(number) || number <= 0) return null
  if (!state || !url) return null
  const repo = text(raw.repo)

  return { number, state, url, ...(repo ? { repo } : {}) }
}

/** The row with whatever of these the server sent and passed the checks. */
export function withRowExtras(item: TowerItem, raw: Raw): TowerItem {
  const requester = parseRequester(raw.requester)
  const project = parseProject(raw.project)
  const prs = list(raw.prs).map(parsePullRequest).filter(present)

  return {
    ...item,
    ...(requester ? { requester } : {}),
    ...(project ? { project } : {}),
    ...(prs.length ? { prs } : {}),
  }
}
