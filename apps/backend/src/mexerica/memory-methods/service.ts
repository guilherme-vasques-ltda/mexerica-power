// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { preferences, stale } from '@/mexerica/memory-control/settings'

import { recentTasks, tried, verifiedProofs } from './evidence'
import { forgetProposal } from './proposals'
import { install, uninstall } from './skills'
import { liveMethods } from './sources'
import { decisions, save } from './store'

import type { Decision } from './store'
import type { Owner } from '@/mexerica/memory-control/settings'

const selection = { id: z.string().regex(/^[a-f0-9]{64}$/u), revision: z.string().min(1).max(64) }

export const change = z.discriminatedUnion('kind', [
  z
    .object({
      ...selection,
      kind: z.literal('confirm'),
      taskId: z.string().min(1).max(200),
      recordId: z.string().uuid(),
      attested: z.literal(true),
    })
    .strict(),
  z
    .object({ ...selection, kind: z.enum(['approve', 'promote', 'reject', 'withdraw', 'remove']) })
    .strict(),
])

export async function listMethods(owner: Owner) {
  const [prefs, saved] = await Promise.all([preferences(owner), decisions().find(owner).toArray()])
  const [live, tasks] = await Promise.all([
    liveMethods(owner, prefs, saved, true),
    recentTasks(owner, prefs),
  ])

  for (const row of saved) {
    // Even when paused, forgotten or superseded the owner can withdraw a Skill.
    if (!live.has(row._id) && (row.skill || row.approvedAt)) live.set(row._id, { row, text: '' })
  }
  const items = await Promise.all(
    [...live.values()].map(async ({ row, text, proposal }) => {
      const proofs = text ? await verifiedProofs(row, prefs, text) : []

      return {
        id: row._id,
        revision: row.revision,
        source: row.source,
        sourceRevision: row.sourceRevision,
        text,
        ...proposal,
        eligible: tasks.filter((task) => tried(task.request, text)).map((task) => task.recordId),
        confirmed: proofs.map((p) => p.taskId),
        rejectedAt: row.rejectedAt?.toISOString(),
        approved: Boolean(row.approvedAt) && proofs.length === 3,
        skill: row.skill?.name,
        unavailable:
          !text ||
          (Boolean(row.approvedAt) && proofs.length !== 3) ||
          (Boolean(row.skill) && !row.approvedAt),
      }
    }),
  )

  if (!(await getTeamMembership(owner.userId, owner.teamId)))
    throw new AppError(403, 'forbidden', 'Team membership required')
  if ((await preferences(owner)).revision !== prefs.revision) stale()

  return {
    items,
    tasks: tasks.map(({ id, title, completedAt, recordId }) => ({
      id,
      title,
      completedAt,
      recordId,
    })),
    paused: prefs.paused,
  }
}

async function current(owner: Owner, id: string, revision: string) {
  const prefs = await preferences(owner)
  const saved = await decisions().findOne({ ...owner, _id: id })
  const methods = await liveMethods(owner, prefs, saved ? [saved] : [], true)
  const match = methods.get(id)
  const row = match?.row

  if (!row || row.revision !== revision || !(await getTeamMembership(owner.userId, owner.teamId)))
    stale()

  return { row, prefs, text: match.text, proposal: match.proposal }
}

// A first decision can race a forget that saw no decisions to delete.
async function saveDecision(row: Decision) {
  const updated = await save(row)

  if (row.revision === row._id) {
    const owner = { userId: row.userId, teamId: row.teamId }

    try {
      await current(owner, row._id, updated.revision)
    } catch (error) {
      await decisions().deleteOne({ ...owner, _id: row._id, revision: updated.revision })
      throw error
    }
  }

  return updated
}

async function deactivate(owner: Owner, id: string, revision: string, reject: boolean) {
  // Withdrawal remains possible when the source is no longer visible.
  const row = reject
    ? (await current(owner, id, revision)).row
    : await decisions().findOne({ ...owner, _id: id, revision })

  if (!row || (!reject && !row.approvedAt && !row.skill)) stale()
  delete row.approvedAt
  if (reject) {
    row.rejectedAt = new Date()
    row.proofs = []
  }
  // Invalidate before object storage. Leave a receipt for retry on conflict.
  const inactive = await saveDecision(row)

  if (inactive.skill) {
    await uninstall(owner, inactive.skill)
    delete inactive.skill
    await save(inactive)
  }
}

export async function changeMethod(owner: Owner, cmd: z.infer<typeof change>) {
  const { id, revision, kind } = cmd

  if (kind === 'reject' || kind === 'withdraw')
    return deactivate(owner, id, revision, kind === 'reject')
  const { row, prefs, text, proposal } = await current(owner, id, revision)

  if (kind === 'remove') return proposal ? forgetProposal(owner, row.memoryId) : stale()
  if (row.skill) stale()
  row.proofs = await verifiedProofs(row, prefs, text)
  if (kind === 'confirm') {
    if (row.approvedAt || row.proofs.length >= 3 || row.proofs.some((p) => p.taskId === cmd.taskId))
      stale()
    row.proofs.push({ taskId: cmd.taskId, recordId: cmd.recordId, attestedAt: new Date() })
    if ((await verifiedProofs(row, prefs, text)).length !== row.proofs.length) stale()
    await saveDecision(row)

    return
  }
  if (row.proofs.length !== 3) stale()
  if (kind === 'approve') {
    if (row.approvedAt) stale()
    await save({ ...row, approvedAt: new Date() })

    return
  }
  if (!row.approvedAt) stale()
  const skill = await install(owner)

  try {
    // The store is external to Mongo. Re-read after the write, then bind
    // the receipt only if both source and approval are still current.
    const latest = await current(owner, id, revision)

    if ((await verifiedProofs(latest.row, latest.prefs, latest.text)).length !== 3) stale()
    await save({ ...row, skill })
  } catch (error) {
    await uninstall(owner, skill)
    throw error
  }
}
