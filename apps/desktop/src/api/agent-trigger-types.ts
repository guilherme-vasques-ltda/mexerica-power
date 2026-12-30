// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type AgentTriggerType = 'cron' | 'webhook' | 'composio' | 'place'

/** An email or calendar Trigger: the account event it wakes on, through Composio. */
export type AgentTriggerComposio = {
  /** e.g. `gmail.new_message`, `google-calendar.event_starting_soon`. */
  event: string
  /** The Personal Credential whose connected account is watched. */
  credentialId: string
  /** As the backend stores it; a field this build does not know is still shown. */
  config?: {
    query?: string
    labelIds?: string
    calendarId?: string
    minutesBeforeStart?: number
    [field: string]: string | number | undefined
  }
}

/** A check before waking by reads (MEP-1574); another kind of gate is shown as set, never edited here. */
export type AgentTriggerReadsStep =
  | { op: 'conversation_new_messages'; sessionId: string; greaterThan?: number }
  | { op: 'people_date'; label: string; personId?: string }
  | { op: 'notes_changed'; category?: string; greaterThan?: number }
  | {
      op: 'task_status'
      taskId: string
      to?: 'open' | 'completed' | 'archived' | 'missing'
    }

export type AgentTriggerReadsGateInput = {
  kind: 'reads'
  steps: AgentTriggerReadsStep[]
  combine?: 'any' | 'all'
  ownerConsent: true
}

/** Takes the person's permission back: the check stays and stops, until it is saved again or removed. */
export type AgentTriggerReadsRevokeInput = { kind: 'reads'; ownerConsent: false }

/** What the server keeps of any check before waking; the editor reads only the `reads` kind. */
export type AgentTriggerScheduledGate = { kind: string; [field: string]: unknown }

// Who created the trigger: absent/'user' = this UI or the API. 'agent' (the
// removed agent trigger tools) and 'automation' only appear on older rows.
export type AgentTriggerSource = 'user' | 'agent' | 'automation'
export type AgentTrigger = {
  scheduleDescription?: string
  canDelete?: boolean
  canManage?: boolean
  /** MEP-1780: this server runs one "Run now" press once, paused or not. Absent from older servers. */
  canRunNow?: true
  /** Offered only for an owned schedule whose restrictions can be preserved. */
  canCopy?: true
  nextRunAt?: string | null
  id: string
  userId: string
  createdByUserId?: string
  executionPrincipalUserId?: string
  executionAuthorizationStatus?: 'unchecked' | 'valid' | 'invalid'
  executionAuthorizationCheckedAt?: string
  executionAuthorizationError?: string
  teamId?: string
  name: string
  triggerType: AgentTriggerType
  cronExpression?: string
  timeZone?: string
  /** Every fire is delivered into this conversation instead of a new one. */
  targetSessionId?: string
  targetBerga?: true
  messageTemplate: string
  enabled: boolean
  source?: AgentTriggerSource
  sourceContext?: { sessionId?: string }
  // Auto-disable time (expiry sweep) — set on time-boxed / automation triggers.
  expiresAt?: string
  timeoutSeconds?: number | null
  timeoutEditable?: false
  /** MEP-1782: where the owner asked the Bot to stop and ask first. Absent from older servers. */
  stopPoints?: string[]
  /** MEP-1783: each run opens one job per item and skips what it handled. Absent from older servers. */
  itemJobs?: boolean
  requireQuote?: boolean
  quoteEditable?: true
  /** MEP-1768: `news` tells the person only when a run found something. Absent from older servers. */
  reserve?: { hours: number; percent: number } | null
  notifyMode?: AgentTriggerNotifyMode
  /** MEP-1768: how the latest runs in `news` mode ended, oldest first. */
  reserveUntil?: string
  reserveOutcome?: { status: 'cancelled' | 'failed'; slot: string }
  newsRuns?: AgentTriggerNewsRun[]
  // Webhook flood guard: min seconds between runs (unset = server default).
  minIntervalSeconds?: number
  // Webhook and email/calendar Triggers: an event that fails these rules starts no turn.
  payloadFilters?: { path: string; in?: string[]; notIn?: string[] }[]
  composio?: AgentTriggerComposio
  /** MEP-1912: a `place` Trigger starts on arriving or leaving; where is known only to the iPhone. */
  place?: { event: string }
  /** The check before waking, when the person set one. Absent from older servers. */
  scheduledGate?: AgentTriggerScheduledGate
  lastRunAt?: string
  /** A scheduled fire last reached the worker, whatever the turn's outcome. */
  lastFiredAt?: string
  /** Due time of the latest scheduled fire that never ran; cleared by the next fire. */
  missedRunAt?: string
  /** MEP-781: the latest runs that went wrong, oldest first. Absent from older servers. */
  runAnomalies?: AgentTriggerRunAnomaly[]
  /** MEP-906: compact diagnostics of the latest webhook delivery. Absent from older servers. */
  lastWebhookDelivery?: AgentTriggerWebhookDelivery
  /** MEP-1022: the message is the event's text alone, with nothing for the Bot to do. Absent from older servers. */
  eventOnlyMessage?: boolean
  createdAt: string
  updatedAt: string
  /** Configuration revision the server supplies for a consent based on this editor. */
  configRevision?: number
  routineAgenda?: 'review' | 'declined' | 'accepted'
  // Present only on the single-trigger GET and the create POST; stripped from
  // list responses to avoid shipping every secret on every refresh.
  webhookSecret?: string
}

/**
 * MEP-781: one run of a scheduled Trigger that went wrong, kept after the next good run. `at` is
 * when it was due, or when a Run now was fired; `reason` is absent when the server did not know.
 */
export type AgentTriggerRunAnomaly = {
  id: string
  kind: 'scheduled' | 'manual'
  at: string
  firedAt?: string
  reason?: 'did-not-run' | 'cut-off-after-tools' | 'timed-out'
  readsDrop?: 'target_busy' | 'check_not_standing'
}

export type AgentTriggerNotifyMode = 'always' | 'news'

/** MEP-1768: one run of a Trigger in `news` mode; no `result` while it runs or when nobody knows. */
export type AgentTriggerNewsRun = {
  id: string
  at: string
  kind?: 'scheduled' | 'manual' | 'webhook'
  result?: 'news' | 'no-news' | 'failed'
  /** Why there was no news, in the Bot's words. Only the owner gets it. */
  reason?: string
}

export type AgentTriggerWebhookDeliveryStatus = 'fired' | 'held' | 'filtered' | 'paused' | 'failed'

export type AgentTriggerWebhookDeliveryReason =
  | 'field_missing'
  | 'value_mismatch'
  | 'trigger_disabled'
  | 'invalid_secret'
  | 'invalid_json'
  | 'rate_limited'
  | 'paused'
  | 'unavailable'
  | 'needs_review'

/** MEP-906: compact diagnostics of the latest webhook delivery. */
export type AgentTriggerWebhookDelivery = {
  status: AgentTriggerWebhookDeliveryStatus
  reason?: AgentTriggerWebhookDeliveryReason
  filterPath?: string
  at: string
}

export type RoutineAgendaOffer =
  | { state: 'available' | 'closed' | 'unavailable' }
  | { state: 'created'; trigger: AgentTrigger }
  | { state: 'existing'; triggerId: string }

export type RoutineAgendaChoice =
  | { action: 'decline' }
  | { action: 'draft'; name: string; timeZone: string; legacyInstructions: string }

export type UpdateAgentTriggerInput = {
  configRevision?: number
  routineAgendaDecision?: 'accept' | 'decline'
  name?: string
  messageTemplate?: string
  cronExpression?: string
  timeZone?: string
  expiresAt?: string | null
  timeoutSeconds?: number | null
  /** An empty list removes them; only sent when the server gave `stopPoints`. */
  stopPoints?: string[]
  /** Only sent when the server gave `itemJobs`. */
  itemJobs?: boolean
  requireQuote?: boolean
  reserve?: { hours: number; percent: number } | null
  notifyMode?: AgentTriggerNotifyMode
  /** `null` takes the check away; only sent when a server announced `gateReads`. */
  scheduledGate?: AgentTriggerReadsGateInput | AgentTriggerReadsRevokeInput | null
  enabled?: boolean
}

/** `duplicate`: the same press had already started it, so nothing ran twice. */
export type RunAgentTriggerResult = { ok: true; fired: string; duplicate?: true }

/** A new scheduled automation. The same `dedupeKey` sent again answers with the one already made. */
export type CreateAgentTriggerInput = {
  triggerType: 'cron'
  name: string
  messageTemplate: string
  targetSessionId: string
  cronExpression: string
  timeZone: string
  dedupeKey: string
  copyFrom?: { id: string; configRevision: number }
  itemJobs?: boolean
  requireQuote?: boolean
}

/** One item an automation follows; `again`: the person asked, and the next run that finds it obeys. */
export type AgentTriggerItem = {
  id: string
  key: string
  status: 'handled' | 'failed' | 'waiting' | 'again'
  handledAt?: string
  job?: { sessionId: string; title: string }
  jobPhase?: 'working' | 'completed'
  quote?:
    { status: 'pending' | 'missing' | 'unconfirmed' } | { status: 'delivered'; versionId: string }
}

export type AgentTriggerQuote = { title: string; content: string; revision: number }

export type AgentTriggerItems = {
  total: number
  lastRun?: {
    at: string
    new: number
    redone: number
    already: number
    failed: number
    left: number
  }
  /** The latest ones, up to 100. */
  items: AgentTriggerItem[]
}

export type AgentTriggerActionsApi = {
  readRoutineAgenda(
    teamId: string,
    targetSessionId: string,
    botId: string,
  ): Promise<RoutineAgendaOffer>
  chooseRoutineAgenda(
    teamId: string,
    targetSessionId: string,
    botId: string,
    choice: RoutineAgendaChoice,
  ): Promise<RoutineAgendaOffer>
  agentTriggerItems(triggerId: string, teamId?: string): Promise<AgentTriggerItems>
  agentTriggerQuote(
    triggerId: string,
    itemId: string,
    versionId: string,
    teamId: string,
  ): Promise<AgentTriggerQuote>
  agentTriggerItemAgain(
    triggerId: string,
    itemId: string,
    again: boolean,
    teamId?: string,
  ): Promise<AgentTriggerItems>
  agentCreateTrigger(input: CreateAgentTriggerInput, teamId: string): Promise<AgentTrigger>
  agentRunTrigger(
    triggerId: string,
    requestId: string,
    teamId?: string,
  ): Promise<RunAgentTriggerResult>
}

export type DeleteAgentTriggerResult = { ok: true; deleted: true }
