// Shared Recall.ai BYOK types for workspace meeting settings (MEP-831).

export const RECALL_REGIONS = ['us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'] as const
export type RecallRegion = (typeof RECALL_REGIONS)[number]
export type RecallSttProvider = 'deepgram' | 'recallai'

export type TeamRecallAccount =
  | { configured: false }
  | {
      configured: true
      bindingId: string
      region: RecallRegion
      last4: string | null
      sttProvider?: RecallSttProvider
      hasCustomTranscriptProvider: boolean
      keyRejectedAt?: string
      keyRejectedReason?: string
      updatedAt: string
    }

export type SaveTeamRecallAccountInput = {
  apiKey: string
  region: RecallRegion
  sttProvider?: RecallSttProvider
}

export type TestTeamRecallAccountInput = {
  apiKey?: string
  region?: RecallRegion
}

export const recallAccountQueryKey = (teamId: string) =>
  ['team', teamId, 'meetings-recall-account'] as const

export function formatRecallKeyMask(last4: string | null): string {
  return last4 ? `••••${last4}` : '••••'
}
