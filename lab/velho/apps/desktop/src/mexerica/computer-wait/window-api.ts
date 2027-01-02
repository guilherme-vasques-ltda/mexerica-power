import type { ComputerWaitDraft } from './contract'

/** The window calls for held sends (MEP-796): drafts of those that did not run, and promotion. */
export type ComputerWaitWindowApi = {
  mexericaComputerWaitDraft(
    sessionId: string,
    waitId: string,
    teamId?: string,
  ): Promise<ComputerWaitDraft>
  mexericaDismissComputerWaitDraft(
    sessionId: string,
    waitId: string,
    teamId?: string,
  ): Promise<{ ok: boolean }>
  mexericaPromoteQueuedMessage(
    sessionId: string,
    messageId: string,
    intentId: string,
    teamId?: string,
    expectedRuntimeId?: string,
  ): Promise<{ status: string; waitId: string; expiresAt: string; serverNow: string }>
}
