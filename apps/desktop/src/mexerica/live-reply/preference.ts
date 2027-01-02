import { localSwitch } from '../project-workspaces/local-switch.ts'

export const LIVE_REPLY_KEY = 'mexerica.liveReply'

const liveReply = localSwitch(LIVE_REPLY_KEY)

/** Whether an Agent's reply shows while it is written; off, the server is never asked for it. */
export const liveReplyEnabled = liveReply.read
export const setLiveReplyEnabled = liveReply.set
export const useLiveReplyEnabled = liveReply.use
