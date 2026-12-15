// Memory guard for turns nobody is watching, and for the owner's own items
// (MEP-716). A turn that is not a live person's (a trigger, a webhook, or a
// turn whose origin is unknown) never writes or deletes memory directly; it
// may only propose. And no Bot tool changes or deletes an item the owner
// wrote or approved, whoever is at the turn.
export type MemoryTurn = 'attended' | 'unattended'
export type MemoryAction = 'write' | 'delete' | 'propose'
export type MemoryOwner = 'user' | 'bot'

export type MemoryVerdict = { allow: true } | { allow: false; reason: string }

const UNATTENDED =
  'This turn runs without the owner, so it cannot save, change or delete memory. Propose the memory to the owner in your report instead.'
const OWNER_ITEM =
  'This memory was written or approved by the owner, so a Bot cannot change or delete it. Ask the owner to change it in Memories.'

/** A person's own turn: stamped as theirs, from a live user. A delegation or trigger is not. */
export const memoryTurnOf = (turn: { origin?: string; human?: boolean }): MemoryTurn =>
  turn.origin === 'user' && turn.human === true ? 'attended' : 'unattended'

/** Where a stored memory came from, as the memory provider records it. */
export type MemoryRecordOrigin = { origin?: string }

export const ownerOfRecord = (record: MemoryRecordOrigin): MemoryOwner =>
  record.origin === 'human' || record.origin === 'review' ? 'user' : 'bot'

export function guardMemoryChange(change: {
  turn: MemoryTurn
  action: MemoryAction
  targetOwner?: MemoryOwner
}): MemoryVerdict {
  if (change.action === 'propose') return { allow: true }
  if (change.targetOwner === 'user') return { allow: false, reason: OWNER_ITEM }
  if (change.turn === 'unattended') return { allow: false, reason: UNATTENDED }

  return { allow: true }
}

/** The memory a save would replace, when it was found: refused when it is the owner's. */
export function refuseOwnerLockedTarget(
  target: MemoryRecordOrigin | null | undefined,
): { ok: false; error: string } | null {
  if (!target) return null
  const verdict = guardMemoryChange({
    turn: 'attended',
    action: 'write',
    targetOwner: ownerOfRecord(target),
  })

  return verdict.allow ? null : { ok: false, error: verdict.reason }
}
