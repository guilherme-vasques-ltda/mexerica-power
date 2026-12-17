import { optionalList } from './env'

export function mexericaPersonalNotesConfig() {
  return {
    // Empty by default. Each entry explicitly enrolls one team and its signed-in user.
    pilot: new Set(optionalList('MEXERICA_PERSONAL_NOTES_PILOT')),
  }
}
