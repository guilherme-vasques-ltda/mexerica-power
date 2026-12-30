import { config } from '@/config'

/** Owner-only writing tools the server offers without running a Bot's tools. */
export const botInterviewCapabilities = () => ({
  botInterview: 1 as const,
  ...(config.mexericaAutomationDraft && { automationDraft: 1 as const }),
})
