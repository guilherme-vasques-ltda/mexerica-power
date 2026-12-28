import { localSwitch } from '../project-workspaces/local-switch.ts'

export const CONVERSATION_LIFECYCLE_KEY = 'mexerica.conversationLifecycle.enabled'

const conversationLifecycle = localSwitch(CONVERSATION_LIFECYCLE_KEY)

export const readConversationLifecycleEnabled = conversationLifecycle.read

export const setConversationLifecycleEnabled = conversationLifecycle.set

/** The local switch for Done for now, Snooze and the lifecycle filters: on unless turned off. */
export const useConversationLifecycleEnabled = conversationLifecycle.use
