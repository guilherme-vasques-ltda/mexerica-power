import { bool } from './env'

/** Search inside the PDFs attached to conversations (MEP-892). On unless set to false, and announced to the apps. */
export function mexericaSearchConfig() {
  return {
    /** Reads the PDFs people attach, keeps their text and lets a person search it. */
    inFiles: bool('MEXERICA_SEARCH_IN_FILES', true),
  }
}
