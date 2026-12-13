import { bool } from './env'

/** Files on an agent's question (MEP-481). Off unless set. */
export function mexericaDecisionFilesConfig() {
  return {
    /** request_user_decision may attach files, shown in the card and the Inbox. */
    enabled: bool('MEXERICA_DECISION_FILES', false),
  }
}
