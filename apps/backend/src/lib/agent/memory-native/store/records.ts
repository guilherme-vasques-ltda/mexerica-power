// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import {
  personalMemoryText,
  personalMessageDraft,
} from '@/mexerica/memory-control/personal-message'
import { invalidateDerived } from '@/mexerica/memory-control/removal'
import { lockedPreferences } from '@/mexerica/memory-control/settings'
import { refuseOwnerLockedTarget } from '@/mexerica/memory-control/unattended-guard'

import { buildCjkSearchText } from '../search-text'

import { availableTo } from './availability'
import { inMemoryPool } from './pool'
import {
  agentMemories,
  findSecretBearingContent,
  LIVE_RECORD_FILTER,
  memoryTextHash,
} from './shared'

import type { AgentMemoryRecord, AgentMemoryRecordType } from '../types'
import type { OwnerConfirmation } from '@/mexerica/memory-control/personal-message'
import type { ClientSession } from 'mongodb'

type Input = {
  /** Authenticated writer, including team writes without an owner. */
  actorUserId?: string
  scope: 'personal' | 'team'
  ownerUserId: string | null
  teamId: string | null
  type: AgentMemoryRecordType
  text: string
  categories?: string[]
  // ADR-0008 track B: authored index line + retrieval keys (see types.ts).
  title?: string | null
  keywords?: string[]
  source: 'save_memory' | 'auto_ingest'
  captureGuard?: (session: ClientSession) => Promise<void>
  conversationId?: string | null
  restrictedToSessionId?: string
  /** A signed-in owner's explicit confirmation of a private app message. */
  ownerConfirmation?: OwnerConfirmation
  // save_memory only: id of an existing live record in the same pool that
  // this write replaces (ADR-0006 supersede — the no-edit-tool answer).
  // Contract: the store only tombstones; emitting the supersede_correction
  // attribution signal is the CALLER's duty (save_memory's personal branch
  // does via onMemorySuperseded). A future team-record supersede caller must
  // wire the same observer or the negative signal is silently lost.
  supersedes?: string | null
}
type Result = { ok: true; memoryId: string; existing: boolean } | { ok: false; error: string }
export async function createMemoryRecord(input: Input): Promise<Result> {
  if (input.scope === 'personal' && !input.ownerUserId) {
    return { ok: false, error: 'personal record requires ownerUserId' }
  }
  if (input.scope === 'team' && !input.teamId) {
    return { ok: false, error: 'team record requires teamId' }
  }
  if (
    input.restrictedToSessionId &&
    (input.scope !== 'personal' || input.conversationId !== input.restrictedToSessionId)
  ) {
    return { ok: false, error: 'Restricted memory must belong to its personal Bot conversation' }
  }
  const confirmation = input.ownerConfirmation

  if (
    input.source === 'auto_ingest' &&
    (!input.captureGuard ||
      confirmation ||
      input.scope !== 'personal' ||
      !input.teamId ||
      !input.conversationId ||
      input.supersedes)
  )
    return { ok: false, error: 'Missing capture authorization' }

  if (
    confirmation &&
    (input.scope !== 'personal' ||
      !input.teamId ||
      !input.conversationId ||
      input.restrictedToSessionId ||
      input.supersedes ||
      !(await personalMemoryText(input.text)))
  )
    return { ok: false, error: 'Invalid personal memory confirmation' }
  // Title and keywords are persisted, indexed, and later shown to models —
  // the fail-closed gate must scan every stored field, not just the body.
  const secretKinds = await findSecretBearingContent({
    text: input.text,
    categories: input.categories,
    title: input.title,
    keywords: input.keywords,
  })

  if (secretKinds) {
    return {
      ok: false,
      error: `Memory contains secret-bearing content (${secretKinds}); remove secrets and reference them indirectly instead.`,
    }
  }
  const textHash = memoryTextHash(input.text)
  const actor = input.actorUserId ?? input.ownerUserId

  if (!actor || (input.scope === 'personal' && actor !== input.ownerUserId))
    return { ok: false, error: 'A verified writer is required' }
  const owner = input.teamId ? { userId: actor, teamId: input.teamId } : null
  const scopePool =
    input.scope === 'personal'
      ? { scope: 'personal' as const, ownerUserId: input.ownerUserId, teamId: input.teamId }
      : { scope: 'team' as const, teamId: input.teamId }
  const pool = {
    ...scopePool,
    restrictedToSessionId: input.restrictedToSessionId ?? { $exists: false },
  }

  // Read once, *outside* the retry loop. A write conflict must not silently
  // adopt a newer human correction as the revision the agent intended to retire.
  if (input.supersedes && !ObjectId.isValid(input.supersedes))
    return { ok: false, error: 'supersedes must be a memory id returned by memory_get' }
  const target = input.supersedes
    ? await agentMemories().findOne(
        { _id: new ObjectId(input.supersedes), ...pool, ...LIVE_RECORD_FILTER },
        { projection: { _id: 1, revision: 1 } },
      )
    : null
  const changed: Result = {
    ok: false,
    error: 'supersedes target not found in this memory pool or changed',
  }

  if (input.supersedes && !target) return changed

  return inMemoryPool<Result>(
    {
      scope: input.scope,
      userId: actor,
      teamId: input.teamId,
      restrictedToSessionId: input.restrictedToSessionId,
    },
    async (session) => {
      const prefs = owner
        ? await lockedPreferences(owner, input.conversationId ?? '', session)
        : null

      if (owner && !prefs) return { ok: false, error: 'Memory unavailable for this source' }
      if (confirmation && owner && prefs && input.conversationId) {
        const draft = await personalMessageDraft(
          {
            ...owner,
            sessionId: input.conversationId,
            messageId: confirmation.messageId,
          },
          session,
          prefs,
        )

        if (draft?.fingerprint !== confirmation.fingerprint)
          return { ok: false, error: 'The source message is unavailable or changed' }
      }
      // Every writer passes the tombstone check: without it, content the user
      // deliberately removed would be silently saved again.
      const match = await agentMemories().findOne(
        { ...pool, $or: [{ textHash }, { retiredHashes: textHash }] },
        {
          session,
          projection: {
            _id: 1,
            textHash: 1,
            forgottenAt: 1,
            disabledAt: 1,
            disabledBy: 1,
            disabledReason: 1,
          },
        },
      )

      // A known id or a matching hash cannot grant access. Check both before
      // returning an existing id, disclosing a removal reason or retiring a fact.
      if (target || match) {
        const ids: ObjectId[] = []

        if (target) ids.push(target._id)
        if (match) ids.push(match._id)

        const visibility = await availableTo(
          actor,
          input.teamId,
          input.conversationId ?? undefined,
          prefs ?? undefined,
        )
        const visible = await agentMemories()
          .find(
            { ...pool, _id: { $in: ids }, $and: [visibility] },
            { session, projection: { _id: 1, origin: 1 } },
          )
          .toArray()

        if (target) {
          const current = visible.find((row) => row._id.equals(target._id))

          if (!current) return changed
          const locked = refuseOwnerLockedTarget(current)

          if (locked) return locked
        }
        if (
          match &&
          (match.forgottenAt ||
            match.textHash !== textHash ||
            !visible.some((row) => row._id.equals(match._id)))
        )
          return { ok: false, error: 'Memory unavailable. Identical content cannot be re-created.' }
      }

      if (match?.disabledAt) {
        // Tombstone: the user removed this content; a later identical save must
        // not silently bring it back (ADR-0005 non-resurrection).
        return {
          ok: false,
          error: `An identical memory was previously removed by the user${
            match.disabledBy ? ` (${match.disabledBy})` : ''
            // The human's stated reason is the strongest signal the model can
            // get here — surface it so the agent understands WHY, not just that.
          }${
            match.disabledReason ? ` with reason: "${match.disabledReason}"` : ''
          } — not re-creating it. If it should come back, restore it from the Memories view instead.`,
        }
      }
      const now = new Date()
      const _id = match?._id ?? new ObjectId()

      if (target && !target._id.equals(_id)) {
        const retired = await agentMemories().updateOne(
          {
            ...pool,
            ...LIVE_RECORD_FILTER,
            _id: target._id,
            revision: target.revision ?? { $exists: false },
          },
          {
            $inc: { revision: 1 },
            $set: { disabledAt: now, disabledBy: actor, supersededBy: _id },
            $unset: { profileSlot: '', recallTerms: '', hybridVector: '' },
          },
          { session },
        )

        if (!retired.matchedCount) return changed
        if (input.teamId) {
          await invalidateDerived(
            {
              userId: actor,
              teamId: input.teamId,
              scope: input.scope,
              memoryId: target._id.toHexString(),
            },
            session,
            false,
          )
        }
      }
      if (match) return { ok: true, memoryId: _id.toHexString(), existing: true }
      const textSearch = buildCjkSearchText([input.text, input.title, ...(input.keywords ?? [])])
      const doc: AgentMemoryRecord = {
        _id,
        scope: input.scope,
        ownerUserId: input.ownerUserId,
        teamId: input.teamId,
        type: input.type,
        text: input.text,
        categories: input.categories ?? [],
        ...(input.title ? { title: input.title } : {}),
        ...(input.keywords?.length ? { keywords: input.keywords } : {}),
        source: input.source,
        ...(confirmation ? { origin: 'human' as const } : {}),
        conversationId: input.conversationId ?? null,
        ...(input.restrictedToSessionId
          ? { restrictedToSessionId: input.restrictedToSessionId }
          : {}),
        textHash,
        ...(textSearch ? { textSearch } : {}),
        createdAt: now,
        updatedAt: now,
      }

      await input.captureGuard?.(session)
      await agentMemories().insertOne(doc, { session })

      return { ok: true, memoryId: doc._id.toHexString(), existing: false }
    },
  )
}
