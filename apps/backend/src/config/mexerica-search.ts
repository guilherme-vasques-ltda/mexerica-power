import { bool } from './env'

/** Search inside the PDFs and .zip files attached to conversations (MEP-892). On unless set to false, and announced to the apps. */
export function mexericaSearchConfig() {
  return {
    /** Reads the PDFs and .zip files people attach, keeps their text and lets a person search it. */
    conversationExcerpts: bool('MEXERICA_SEARCH_CONVERSATION_EXCERPTS', true),
    inFiles: bool('MEXERICA_SEARCH_IN_FILES', true),
  }
}
