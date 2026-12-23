import { bool } from './env'

/** The chat's message queue (MEP-162). Each part is on unless set to false, and announced to the apps. */
export function mexericaMessageQueueConfig() {
  return {
    /** Apps queue a send made while the agent works, one turn each, instead of steering. */
    queueFirst: bool('MEXERICA_QUEUE_FIRST', true),
    /** A sender can reorder their own waiting messages. */
    reorder: bool('MEXERICA_QUEUE_REORDER', true),
  }
}
