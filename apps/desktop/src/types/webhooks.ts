export type WebhookEvent =
  'session.turn.completed' | 'session.turn.failed' | 'session.input_required' | 'task.reported'

export type WebhookScope = 'session' | 'team'

export type WebhookAttempt = {
  at: string
  status: number | null
  ok: boolean
  error?: string
  type: string
}

export type TeamWebhook = {
  id: string
  name: string
  url: string
  scope?: WebhookScope
  events: WebhookEvent[]
  /** Header names only; their values never leave the backend. */
  headers: string[]
  enabled: boolean
  /** Why delivery switched the endpoint off, until someone switches it back on. */
  disabledReason: string | null
  lastDelivery: WebhookAttempt | null
  hasSigningSecret?: boolean
  signingSecretRotatedAt?: string | null
  authorizationValid?: boolean
  createdAt: string
  updatedAt: string
}

export type WebhookListing = { webhooks: TeamWebhook[]; events: WebhookEvent[] }

export type WebhookInput = {
  name: string
  url: string
  scope?: WebhookScope
  events: WebhookEvent[]
  /** The full list. On update, a header without a value keeps its stored one. */
  headers: { name: string; value?: string }[]
  enabled?: boolean
  reauthorize?: boolean
}

export type WebhookMutationResult = {
  webhook: TeamWebhook
  signingSecret?: string | null
}

export type WebhookRotateSecretOptions = {
  graceHours?: number
}

export type WebhookDeliverySummary = {
  id: string
  event: WebhookEvent | null
  sessionId: string
  state: 'pending' | 'delivered' | 'skipped' | 'failed'
  attempts: number
  status: number | null
  error: string | null
  createdAt: string
  nextAttemptAt: string
  deliveredAt: string | null
}

export type WebhookTestResult = { ok: boolean; status: number | null; error: string | null }
