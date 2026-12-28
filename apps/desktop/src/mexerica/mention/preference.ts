import { localSwitch } from '../project-workspaces/local-switch.ts'

export const MENTION_MODELS_KEY = 'mexerica.mentionModels.enabled'

const mentionModels = localSwitch(MENTION_MODELS_KEY)

export const setMentionModelsEnabled = mentionModels.set

/** The local switch: suggest models in @ is on unless this device turned it off. */
export const useMentionModelsEnabled = mentionModels.use
