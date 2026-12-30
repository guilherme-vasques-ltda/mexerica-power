// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// In-memory fixture for consulta.test.ts. It has no runtime entry point.
import { randomUUID } from 'node:crypto'

import { LIMITS } from '../../berga/dispatch-limits'
import { TICKET_TTL_MS } from '../../bot-storage/ticket'
import { guardMemoryChange, memoryTurnOf } from '../../memory-control/unattended-guard'
import { operation } from '../operations'
import { canFetch, checkout, turnMinutes } from '../turn-deadline'

import { scopeAvailable } from './consulta-scope-fixture'

import type { Link, Turn } from '../store'
import type { FileRef, Live, Scope } from './consulta-scope-fixture'

type Preview = Readonly<{
  id: string
  scope: Scope
  text: string
  purpose: string
  expiresAt: number
  responseLimit: number
  file?: FileRef
}>
type Person = { userId: string; human: boolean }
type Approval = Readonly<{ previewId: string; requestId: string }>
type Ticket = Readonly<{ id: string; requestId: string; expiresAt: number }>
type Result = {
  requestId: string
  originId: string
  stepId: string
  arrivedAt: number
  kind: 'in-step' | 'late' | 'evidence-only'
  text: string
}

const minute = 60_000

export function consulta(now: () => number, live: () => Live, startedAt: number) {
  const previews = new Map<string, Preview>()
  const approvals = new Map<string, Approval>()
  const tickets = new Map<string, Ticket>()
  const history: Result[] = []
  const resumed = new Set<string>()
  let active: { preview: Preview; turn: Turn } | undefined
  const provider = {
    _id: live().scope.linkId,
    userId: live().scope.userId,
    teamId: live().scope.teamId,
    name: 'Dots',
    account: 'Fixture',
    grants: [],
    turns: [],
    expiresAt: new Date(live().linkExpiresAt),
    provider: 'dots',
    schedule: { from: 9, to: 17, timeZone: 'America/Sao_Paulo' },
  } satisfies Link

  function available(preview: Preview, state: Live) {
    return now() < preview.expiresAt && scopeAvailable(preview.scope, state, now())
  }

  function fileAllowed(file: FileRef, current: FileRef | undefined, scope: Scope) {
    return (
      current &&
      now() < Math.min(file.expiresAt, current.expiresAt) &&
      file.id === current.id &&
      file.version === current.version &&
      file.audience === scope.recipientId &&
      current.audience === file.audience &&
      current.bytes === file.bytes &&
      current.operation === 'get'
    )
  }

  return {
    preview(text: string, purpose: string, expiresAt: number, file?: FileRef) {
      const { scope } = live()
      const id = randomUUID()
      // Run the same request shape and text limit check as the actual bridge.
      const parsed = operation.safeParse({
        kind: 'ask',
        id: scope.linkId,
        channel: scope.channel,
        request: id,
        text,
      })

      if (
        !parsed.success ||
        parsed.data.kind !== 'ask' ||
        parsed.data.text !== text ||
        !purpose ||
        expiresAt <= now()
      )
        return
      if (
        file &&
        (!fileAllowed(file, live().file, scope) ||
          !Number.isSafeInteger(file.bytes) ||
          file.bytes < 1)
      )
        return
      const preview = Object.freeze({
        id,
        scope: Object.freeze({ ...scope }),
        text,
        purpose,
        expiresAt,
        responseLimit: 8_000,
        ...(file && { file: Object.freeze({ ...file }) }),
      })

      previews.set(id, preview)

      return preview
    },
    approve(id: string, person: Person) {
      const preview = previews.get(id)
      const state = live()

      if (
        !preview ||
        !person.human ||
        person.userId !== preview.scope.userId ||
        !available(preview, state) ||
        state.stage !== 'running' ||
        (preview.file && !fileAllowed(preview.file, state.file, preview.scope)) ||
        now() >= startedAt + LIMITS.deadlineMs
      )
        return
      const prior = approvals.get(id)

      if (prior) return prior
      if (active) return
      const requestId = randomUUID()
      const approval = Object.freeze({ previewId: id, requestId })
      const queuedAt = new Date(now())

      approvals.set(id, approval)
      active = {
        preview,
        turn: {
          id: requestId,
          request: id,
          channel: preview.scope.channel,
          epoch: preview.scope.epoch,
          text: preview.text,
          state: 'pending',
          expiresAt: new Date(queuedAt.getTime() + turnMinutes(provider, queuedAt) * minute),
        },
      }

      return approval
    },
    pickup(requestId: string, recipientId: string) {
      const state = live()
      const at = new Date(now())

      if (
        !active ||
        active.turn.id !== requestId ||
        active.preview.scope.recipientId !== recipientId ||
        !available(active.preview, state) ||
        state.stage === 'review' ||
        !canFetch(active.turn, at)
      )
        return
      const { preview, turn } = active
      const file = preview.file
      const currentFile = state.file

      if (file && !fileAllowed(file, currentFile, preview.scope)) return
      const changes = checkout(provider, turn, at)

      turn.state = changes.$set['turns.$[target].state']
      turn.expiresAt = changes.$set['turns.$[target].expiresAt']
      turn.claimUntil = changes.$set['turns.$[target].claimUntil']
      const ticket =
        file &&
        currentFile &&
        Object.freeze({
          id: randomUUID(),
          requestId,
          expiresAt: Math.min(
            now() + TICKET_TTL_MS,
            preview.expiresAt,
            turn.expiresAt.getTime(),
            file.expiresAt,
            currentFile.expiresAt,
            state.linkExpiresAt,
          ),
        })

      if (ticket) tickets.set(ticket.id, ticket)

      return { requestId, text: turn.text, purpose: preview.purpose, ...(ticket && { ticket }) }
    },
    readFile(ticketId: string, recipientId: string) {
      const state = live()
      const ticket = tickets.get(ticketId)

      if (
        !active ||
        !ticket ||
        ticket.requestId !== active.turn.id ||
        now() >= ticket.expiresAt ||
        active.turn.state !== 'claimed' ||
        active.preview.scope.recipientId !== recipientId ||
        !available(active.preview, state) ||
        state.stage === 'review' ||
        !active.preview.file ||
        !fileAllowed(active.preview.file, state.file, active.preview.scope)
      )
        return

      return {
        file: active.preview.file.id,
        version: active.preview.file.version,
        bytes: active.preview.file.bytes,
      }
    },
    respond(requestId: string, recipientId: string, text: string) {
      const state = live()

      if (
        !active ||
        active.turn.id !== requestId ||
        active.preview.scope.recipientId !== recipientId ||
        !available(active.preview, state) ||
        now() >= active.turn.expiresAt.getTime() ||
        !text.trim() ||
        text.length > active.preview.responseLimit
      )
        return 'refused'
      const saved = history.find((result) => result.requestId === requestId)

      if (saved) return saved.text === text ? 'duplicate' : 'conflict'
      if (active.turn.state !== 'claimed') return 'refused'

      const { originId, stepId } = active.preview.scope
      const late = state.stage === 'done' || now() >= startedAt + LIMITS.deadlineMs
      const kind = state.stage === 'review' ? 'evidence-only' : late ? 'late' : 'in-step'

      active.turn.state = 'answered'
      history.push({ requestId, originId, stepId, arrivedAt: now(), kind, text })

      return kind
    },
    resume(requestId: string, person: Person) {
      if (
        !active ||
        !person.human ||
        person.userId !== active.preview.scope.userId ||
        !available(active.preview, live()) ||
        live().stage !== 'done' ||
        resumed.has(requestId) ||
        !history.some((result) => result.requestId === requestId && result.kind === 'late')
      )
        return false
      resumed.add(requestId)

      return true
    },
    proposeMemory(requestId: string, selected: string) {
      const answer = history.find((result) => result.requestId === requestId)

      if (
        !active ||
        !answer ||
        !selected ||
        !answer.text.includes(selected) ||
        !available(active.preview, live())
      )
        return
      const guard = guardMemoryChange({ turn: memoryTurnOf({ origin: 'external', human: false }) })

      if (!guard.allow)
        return {
          state: 'proposal' as const,
          originId: answer.originId,
          requestId,
          selected,
          source: active.preview.scope.recipientId,
          receivedAt: new Date(answer.arrivedAt).toISOString(),
        }
    },
    history: () => history.map((result) => ({ ...result })),
    queuedUntil: () => active?.turn.expiresAt.getTime(),
  }
}
