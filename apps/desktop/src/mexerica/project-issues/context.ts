// What every row and card needs, so the list and the board do not carry it through each level.
import { createContext, useContext } from 'react'

import type { Issue, IssueMeta, IssueTask } from '../../../shared/mexerica/project-issues/model'
import type { Where } from './queries'

export type Property = 'state' | 'priority' | 'assignee' | 'labels' | 'cycle' | 'project'

export type Bot = { avatar?: string; avatarBackground?: string }

export type Board = {
  at: Where
  meta: IssueMeta | undefined
  canWrite: boolean
  saving: ReadonlySet<string>
  /** The Tasks on each issue, the most recent first. */
  tasks: ReadonlyMap<string, IssueTask[]>
  bots: ReadonlyMap<string, Bot>
  running: ReadonlySet<string>
  expanded: ReadonlySet<string>
  /** The issue the screen was opened at. */
  current: string | null
  toggle: (key: string) => void
  open: (issueId: string) => void
  pick: (property: Property, issue: Issue, anchor: Element) => void
  retry: (sessionId: string) => void
}

export const BoardContext = createContext<Board | null>(null)

export function useBoard() {
  const board = useContext(BoardContext)

  if (!board) throw new Error('No issue board')

  return board
}
