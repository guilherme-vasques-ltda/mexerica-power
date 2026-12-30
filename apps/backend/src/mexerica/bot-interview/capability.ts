import { automationDraftEnabled } from '@/config/mexerica-automation-draft'

/** Owner-only writing tools the server offers without running a Bot's tools. */
export const botInterviewCapabilities = () => ({
  botInterview: 1 as const,
  ...(automationDraftEnabled() && { automationDraft: 1 as const }),
})
