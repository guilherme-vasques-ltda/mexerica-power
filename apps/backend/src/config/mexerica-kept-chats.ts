import { bool } from './env'

/** Lets the desktop app keep an encrypted copy of a person's chats, to open them before the server answers. */
export function mexericaKeptChatsEnabled(): boolean {
  return bool('MEXERICA_KEPT_CHATS', false)
}
