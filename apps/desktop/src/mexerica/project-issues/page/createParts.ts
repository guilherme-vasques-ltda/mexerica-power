// Creating the parts a split suggested, then starting a Task on each when asked. Every part keeps
// its two ids, so trying again never makes a second sub-issue or a second Task.
import { locale, t } from '../../../i18n'
import { issuesCall } from '../client'

import { subIssueDraft } from './subIssueDraft'

import type { Issue, StartedTask } from '../../../../shared/mexerica/project-issues/model'
import type { Where } from '../queries'

export type Part = {
  id: string
  startId: string
  title: string
  chosen: boolean
  created?: Issue
  started?: boolean
  failed?: 'create' | 'start'
}

export const newPart = (title: string): Part => ({
  id: crypto.randomUUID(),
  startId: crypto.randomUUID(),
  title,
  chosen: true,
})

export const wanted = (part: Part) => part.chosen && Boolean(part.title.trim())

/** How many Tasks are asked for at once. */
const STARTS = 3

type Run = {
  at: Where
  parent: Issue
  /** The Agent that works on each; without one, nothing is started. */
  botId?: string
  changed: (parts: Part[]) => void
}

export async function createParts(parts: Part[], { at, parent, botId, changed }: Run) {
  const now = parts.map((part): Part => ({ ...part, failed: undefined }))
  const report = () => changed(now.map((part) => ({ ...part })))
  const { projectId } = at

  report()
  // One at a time, so they keep the order they were read in.
  for (const part of now.filter((each) => wanted(each) && !each.created)) {
    try {
      const made = await issuesCall<{ issue: Issue }>(at.teamId, {
        kind: 'projectIssueCreate',
        projectId,
        draft: subIssueDraft(parent, part.id, part.title.trim()),
      })

      part.created = made.issue
    } catch {
      part.failed = 'create'
    }
    report()
  }
  if (!botId) return now
  const waiting = now.filter((each) => each.chosen && each.created && !each.started)
  const start = async () => {
    for (let part = waiting.shift(); part; part = waiting.shift()) {
      const issue = part.created!

      try {
        await issuesCall<StartedTask>(at.teamId, {
          kind: 'projectIssueStart',
          projectId,
          issueId: issue.id,
          id: part.startId,
          botId,
          request: t('Do {id}: {title}', { id: issue.identifier, title: issue.title }),
          locale,
        })
        part.started = true
      } catch {
        part.failed = 'start'
      }
      report()
    }
  }

  await Promise.all(Array.from({ length: STARTS }, start))

  return now
}
