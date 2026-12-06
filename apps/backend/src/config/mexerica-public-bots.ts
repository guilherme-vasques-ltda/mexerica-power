import { bool } from './env'

/** Public Bots (MEP-207): off unless set, until the owner decides who may read their chats. */
export function mexericaPublicBotsConfig() {
  return {
    /** Teammates find a person's Bot and bring it into chats without its owner. */
    enabled: bool('MEXERICA_PUBLIC_BOTS', false),
  }
}
