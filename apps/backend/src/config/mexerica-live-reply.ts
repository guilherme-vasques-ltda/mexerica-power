import { bool } from './env'

/** An Agent's reply shows to its owner while it is written. Off, it shows once it is posted. */
export function mexericaLiveReplyEnabled(): boolean {
  return bool('MEXERICA_LIVE_REPLY', true)
}
