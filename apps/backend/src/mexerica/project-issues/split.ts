// Suggests how to split an issue into sub-issues. It reads and answers; it creates nothing.
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { redactSecrets } from '@/lib/secrets/scan'
import { withoutSecrets } from '@/mexerica/secret-values'
import { claimOnce, keyCheckCounters, reserveKeyCheck } from '@/mexerica/voice/key-store'

import { openLinked } from './open'
import { ISSUE_DETAIL_QUERY } from './queries'
import { scopedIssue } from './read'
import { readTitles, SPLIT_SYSTEM, splitPrompt } from './split-answer'
import { SPLIT_TIMEOUT_MS, splitAiDeps, splitConnection, splitUnsupported } from './split-ai'

import type { LinkPlace } from './link'
import type { ScopedIssue } from './scope'
import type { SplitSource } from './split-answer'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'

export const SPLITS_PER_DAY = 50
const DAY_MS = 24 * 60 * 60 * 1000
/** Longer than an answer may take, for a server that stopped in the middle of one. */
const LOCK_MS = 2 * SPLIT_TIMEOUT_MS
const ANSWER_CHARS = 4000

type Read = ScopedIssue & {
  title: string
  description?: string | null
  children: { nodes: { title: string }[] }
}
type Input = { botId?: string; locale?: string }

const failed = () => new AppError(502, 'issue_split_failed', 'No suggestion could be made')

async function ask(
  person: Owner,
  place: LinkPlace,
  source: SplitSource,
  { botId, locale }: Input,
  signal: AbortSignal,
) {
  const connection = await splitConnection(person, botId)
  const text = splitPrompt((await withoutSecrets(source)) as SplitSource, locale)
  let asked = false
  let spent = false
  let broke = false
  const answer = await splitAiDeps
    .answer({
      ...connection,
      system: SPLIT_SYSTEM,
      text,
      scope: { teamId: place.teamId, sessionId: `project-issues:${place.projectId}` },
      maxChars: ANSWER_CHARS,
      timeoutMs: SPLIT_TIMEOUT_MS,
      signal,
      ready: async () => {
        asked = await reserveKeyCheck(`issue-split:${person.userId}`, SPLITS_PER_DAY, DAY_MS)
        spent = !asked

        return asked
      },
    })
    .catch((error: unknown) => {
      broke = true
      // Only the kind of error: its message may quote the issue.
      logEvent('info', 'mexerica.issue_split.failed', {
        error: error instanceof Error ? error.name : 'unknown',
      })

      return undefined
    })

  if (spent) throw new AppError(429, 'issue_split_limit', 'No more suggestions can be made today')
  if (signal.aborted || broke) throw failed()
  if (!asked) throw splitUnsupported()
  const titles = answer ? readTitles(answer, [source.title, ...source.parts]) : null

  if (!titles) throw failed()

  return Promise.all(titles.map(async (title) => (await redactSecrets(title)).redacted))
}

export async function splitIssue(
  person: Owner,
  place: LinkPlace,
  issueId: string,
  input: Input,
  signal: AbortSignal,
  fetch?: LinearFetch,
) {
  const issue = await openLinked(
    person,
    place,
    fetch,
    (session, scope) => scopedIssue<Read>(session, scope, issueId, ISSUE_DETAIL_QUERY),
    { write: true },
  )
  const source = {
    title: issue.title,
    description: issue.description,
    parts: issue.children.nodes.map((child) => child.title),
  }
  const lock = `issue-split-running:${place.teamId}:${issueId}`

  if (!(await claimOnce(lock, LOCK_MS)))
    throw new AppError(409, 'issue_split_busy', 'This issue is already being split')
  try {
    return { titles: await ask(person, place, source, input, signal) }
  } finally {
    await keyCheckCounters().deleteOne({ _id: lock })
  }
}
