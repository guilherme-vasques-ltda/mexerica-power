import type { WorkRow } from './tree'
import type { ReactNode } from 'react'

/** What a person does to a row without leaving the tree. */
export type WorkTreeActions = {
  /** The question the work waits on, when it asked one. */
  question: (row: WorkRow) => string | undefined
  canStop: (row: Pick<WorkRow, 'conversation' | 'finished'>) => boolean
  /** The viewer may write to this work, so they may start it again. */
  canResume: (row: WorkRow) => boolean
  /** Something is open under the row and takes the place of its buttons. */
  busy: (row: WorkRow) => boolean
  onReply: (row: WorkRow) => void
  onRetry: (row: WorkRow) => void
  onResume: (row: WorkRow) => void
  onStop: (row: Pick<WorkRow, 'conversation' | 'hasChildren'>) => void
  below: (row: Pick<WorkRow, 'conversation'>) => ReactNode
}
