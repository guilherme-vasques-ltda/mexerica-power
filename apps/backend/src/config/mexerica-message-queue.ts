import { bool } from './env'

/** The chat's message queue (MEP-162). Each part is off unless set, and announced to the apps. */
export function mexericaMessageQueueConfig() {
  return {
    /** Apps queue a send made while the agent works, one turn each, instead of steering. */
    queueFirst: bool('MEXERICA_QUEUE_FIRST', false),
    /** A sender can reorder their own waiting messages. */
    reorder: bool('MEXERICA_QUEUE_REORDER', false),
    /** A sender can edit the text of their own waiting message. */
    edit: bool('MEXERICA_QUEUE_EDIT', false),
  }
}
