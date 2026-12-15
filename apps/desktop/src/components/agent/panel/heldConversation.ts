// Mexerica (MEP-796): a first message held for its offline computer. The conversation opens here
// with nothing in it; the server creates it when it accepts the hold, and the message waits in
// the queue strip, as any held send does, until the computer comes back.
import { onLocalRuntime } from '../../../mexerica/computer-wait/sendFields.ts'

import { retainOpenedTabs } from './sessionContinuity.ts'
import { uid } from './stall.ts'

import type { PanelCtx } from './ctx'
import type { Tab } from './model'

type HeldConversationCtx = Pick<
  PanelCtx,
  | 'credentialAccessRef'
  | 'newConversationCredentialAccess'
  | 'newConversationRuntime'
  | 'newConversationSessionConfig'
  | 'setTabs'
  | 'tabsRef'
  | 'teamId'
  | 'uploadingTabsRef'
>

/** The new tab's id, or null when the picked runtime cannot hold a send (not on a computer). */
export function openHeldConversation(ctx: HeldConversationCtx, prompt: string): string | null {
  const runtime = ctx.newConversationRuntime

  if (
    !ctx.teamId ||
    runtime?.status !== 'active' ||
    runtime.starting ||
    !onLocalRuntime(runtime.id)
  )
    return null
  const credentialAccess = ctx.newConversationCredentialAccess
  const tab: Tab = {
    id: uid(),
    sessionId: uid(),
    agentRuntime: runtime.provider,
    runtimeId: runtime.id,
    runtimeLabel: runtime.label,
    title: prompt.length > 32 ? `${prompt.slice(0, 32)}…` : prompt,
    messages: [],
    streaming: false,
    connected: false,
    phase: null,
    streamId: null,
    streamStartedAt: null,
    error: null,
    autoResumeAttempts: 0,
    credentialAccess,
    readOnly: false,
    slackThread: null,
    // Not on the server until it accepts the hold: its files upload for the team, not the chat.
    stored: false,
    ...(Object.keys(ctx.newConversationSessionConfig).length
      ? { heldInitialSessionConfig: ctx.newConversationSessionConfig }
      : {}),
  }
  const open = (tabs: Tab[]) => [...tabs, tab]

  ctx.credentialAccessRef.current.set(tab.sessionId, credentialAccess)
  // At once too: the send that follows reads the tab before React renders it.
  ctx.tabsRef.current = open(ctx.tabsRef.current)
  ctx.setTabs(open)

  return tab.id
}

/** Keep the home draft visible until acceptance and discard a refused provisional tab. */
export function finishHeldConversation(ctx: HeldConversationCtx, tabId: string, accepted: boolean) {
  const tab = ctx.tabsRef.current.find((entry) => entry.id === tabId)

  if (!tab) return
  if (!accepted) ctx.credentialAccessRef.current.delete(tab.sessionId)

  const update = (tabs: Tab[]) =>
    accepted
      ? retainOpenedTabs(tabs, new Set([...ctx.uploadingTabsRef.current, tabId]))
      : tabs.filter((entry) => entry.id !== tabId)

  ctx.tabsRef.current = update(ctx.tabsRef.current)
  ctx.setTabs(update)
}
