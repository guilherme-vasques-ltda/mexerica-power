// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a step did and what is known of it, in the same words in the conversation and on the bar.
import type { ResultLine } from '../../../shared/mexerica/skyberga-result.ts'
import type { SkyKey } from './copy.ts'

export const actionText = {
  open: 'App or website|stepResult',
  type: 'Typing|stepResult',
  click: 'Click|stepResult',
  key: 'Key press|stepResult',
  scroll: 'Scrolling|stepResult',
  send: 'Sending|stepResult',
  message: 'Message',
  note: 'Note',
  file: 'File',
  submit: 'Form submission|stepResult',
  delete: 'Permanent deletion|stepResult',
  save: 'Saving changes|stepResult',
} satisfies Record<ResultLine['action'], SkyKey>
export const outcomeText = {
  changed: 'The screen changed|stepResult',
  saved: 'The app confirmed the save',
  sent: 'The chat marked the message as sent',
  answered: 'The page responded',
  uncertain: 'Not confirmed',
  skipped: 'Not done',
  cancelled: 'You cancelled',
  noNotice: 'Not done: notice unavailable',
} satisfies Record<ResultLine['outcome'], SkyKey>
