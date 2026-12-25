import { JournalWriter, deriveEventId } from '@/lib/journal'
import { logError } from '@/lib/observability'

import { findActivePlanForConversation } from '../plans'

import { captureToolIntent, captureToolResult } from './events'
import { getJournalCollection } from './helpers'

import type { JournalContext } from './events'
import type { AgentJournalInit, ToolAuthorization } from './types'
import type { AuditEventType, JournalDoc, JsonValue } from '@/lib/journal'
import type { Collection } from 'mongodb'

export class AgentJournal {
  private readonly actor: { userId: string; teamId: string | null }
  private readonly base: {
    conversationId: string
    requestId: string
    streamId: string
    modelId: string
  }
  private writerInstance: JournalWriter | null
  private collectionInstance: Collection<JournalDoc> | null
  private readonly resolveActivePlan: (
    sessionId: string,
    scope: { teamId: string | null; userId: string },
  ) => Promise<{ planNumber: number; approvedBy?: string } | null>
  private authorizationPromise: Promise<ToolAuthorization | null> | null = null

  constructor(init: AgentJournalInit) {
    this.actor = { userId: init.userId, teamId: init.teamId }
    this.base = {
      conversationId: init.conversationId,
      requestId: init.requestId,
      streamId: init.streamId,
      modelId: init.modelId,
    }
    this.writerInstance = init.writer ?? null
    this.collectionInstance = init.collection ?? null
    this.resolveActivePlan = init.resolveActivePlan ?? findActivePlanForConversation
  }

  /**
   * Execution authorization for this run's tool calls: a whole turn either
   * executes an approved/executing plan or is agent-initiated (the user's
   * implicit authorization is the conversation itself). Resolved once per run;
   * a lookup failure yields null and the payload simply omits the field — never
   * a guessed attribution.
   */
  private authorization(): Promise<ToolAuthorization | null> {
    if (!this.authorizationPromise) {
      this.authorizationPromise = this.resolveActivePlan(this.base.conversationId, this.actor)
        .then((plan): ToolAuthorization =>
          plan
            ? {
                kind: 'plan-approved',
                basis: 'active-plan',
                planNumber: plan.planNumber,
                ...(plan.approvedBy ? { approvedBy: plan.approvedBy } : {}),
              }
            : { kind: 'agent-initiated', basis: 'no-active-plan' },
        )
        .catch((err: unknown) => {
          logError('journal.authorization_lookup_failed', err, {
            session_id: this.base.conversationId,
          })

          return null
        })
    }

    return this.authorizationPromise
  }

  private async collection(): Promise<Collection<JournalDoc>> {
    if (!this.collectionInstance) this.collectionInstance = await getJournalCollection()

    return this.collectionInstance
  }

  private async writer(): Promise<JournalWriter> {
    if (!this.writerInstance) this.writerInstance = new JournalWriter(await this.collection())

    return this.writerInstance
  }

  private session(toolCallId: string | null = null) {
    return {
      conversationId: this.base.conversationId,
      requestId: this.base.requestId,
      streamId: this.base.streamId,
      toolCallId,
      modelId: this.base.modelId,
    }
  }

  /** The call already happened or was decided, so a failed write is logged and never thrown. */
  private async appendOpen(
    type: AuditEventType,
    payload: JsonValue,
    idParts: { toolCallId?: string } = {},
  ): Promise<void> {
    try {
      const writer = await this.writer()

      await writer.append({
        eventId: deriveEventId(type, {
          conversationId: this.base.conversationId,
          requestId: this.base.requestId,
          toolCallId: idParts.toolCallId ?? null,
          messageId: null,
          qualifier: null,
        }),
        type,
        actor: this.actor,
        session: this.session(idParts.toolCallId ?? null),
        payload,
      })
    } catch (err) {
      logError('journal.append_failed', err, {
        journal_event_type: type,
        session_id: this.base.conversationId,
        request_id: this.base.requestId,
        user_id: this.actor.userId,
      })
    }
  }

  private context(): JournalContext {
    return {
      appendOpen: (type, payload, idParts) => this.appendOpen(type, payload, idParts),
      authorization: () => this.authorization(),
    }
  }

  /**
   * A plan approval/rejection — the human authorization event on the chain.
   * This is the trust root a tool intent's plan-approved attribution points
   * back at, so it belongs on the tamper-evident chain, not just the mutable
   * plans collection. The actor is whoever decided (may differ from the
   * conversation owner).
   *
   * eventId derives from (conversation, plan#, decision, decidedAt): the
   * decidedAt timestamp is re-stamped on every approval, and cleared+re-set
   * when a failed plan is retried and re-approved — so a genuinely new
   * authorization is a new chain event, while an accidental re-journal of the
   * SAME decision still dedupes.
   */
  async planDecision(input: {
    planNumber: number
    decision: 'approved' | 'rejected'
    decidedAt: string
  }): Promise<void> {
    await this.appendOpen(
      'user_approval',
      { planNumber: input.planNumber, decision: input.decision, decidedAt: input.decidedAt },
      { toolCallId: `${input.decision}:${input.decidedAt}` },
    )
  }

  async toolIntent(input: { toolName: string; toolCallId: string; input: unknown }): Promise<void> {
    await captureToolIntent(this.context(), input)
  }

  async toolResult(result: {
    toolName: string
    toolCallId: string
    success: boolean
    output: unknown
    durationMs: number
  }): Promise<void> {
    await captureToolResult(this.context(), result)
  }
}
