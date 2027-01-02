// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { localSwitch } from '../project-workspaces/local-switch.ts'

export const PROMPT_LINK_ENABLED_KEY = 'mexerica.promptLink.enabled'

const promptLink = localSwitch(PROMPT_LINK_ENABLED_KEY)

export const readPromptLinkEnabled = promptLink.read
export const setPromptLinkEnabled = promptLink.set

/** Local switch for ready-to-send request links: on unless this device turned it off. */
export const usePromptLinkEnabled = promptLink.use

/** Drops the new context fields when the switch is off; the basic link keeps working. */
export function promptLinkPayload<T extends Record<string, unknown>>(payload: T): T {
  if (readPromptLinkEnabled()) return payload
  const {
    projectId: _projectId,
    groupId: _groupId,
    repo: _repo,
    pr: _pr,
    title: _title,
    ...basic
  } = payload

  return basic as T
}
