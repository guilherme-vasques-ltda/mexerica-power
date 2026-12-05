// Runs one erasure job through its steps (MEP-183): discover, block, external, children, parents,
// verify. Each step resumes from what was saved: a run that stops anywhere is picked up by the
// next, on any replica, without memory. Anything not confirmed holds the job, never the receipt.
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'

import {
  LostLease,
  ackEffect,
  advance,
  claimJob,
  fieldKey,
  holdJob,
  jobs,
  manifests,
  releaseJob,
  saveManifest,
  savedManifest,
} from './store'

import type { HoldReason, Job } from './store'
import type { Domain, Parent, Target } from './types'

export type Plan = {
  domains: Domain[]
  parent: Parent
  /** Collections of this kind no domain erases yet: the parents wait for them. */
  pending: string[]
}

type Outcome = { state: Job['state'] | 'held'; reason?: HoldReason; detail?: string }

const sum = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0)

async function residue(target: Target, plan: Plan, job: Job, withParent: boolean) {
  const left: Record<string, number> = {}

  for (const domain of plan.domains) {
    const manifest = (await savedManifest(job._id, domain.name))!

    for (const [name, count] of Object.entries(await domain.residue(target, manifest)))
      if (count) left[`${domain.name}.${name}`] = count
  }
  if (withParent)
    for (const [name, count] of Object.entries(await plan.parent.residue(target)))
      if (count) left[`parent.${name}`] = count

  return left
}

/** Every effect still waiting for the other side to confirm it. */
async function unconfirmed(target: Target, plan: Plan, job: Job, token: string | null) {
  const waiting: string[] = []

  for (const domain of plan.domains) {
    const manifest = (await savedManifest(job._id, domain.name))!

    for (const effect of domain.effects?.(target, manifest) ?? []) {
      if (manifest.acked[fieldKey(effect.key)]) continue
      const ok = token
        ? await effect.run().catch((error: unknown) => {
            logError('mexerica.origin_erasure.effect_failed', error, { domain: domain.name })

            return false
          })
        : false

      if (ok && token) await ackEffect(job._id, token, domain.name, effect.key)
      else waiting.push(`${domain.name}:${effect.key.split(':')[0]!}`)
    }
  }

  return waiting
}

async function step(job: Job, token: string, plan: Plan, target: Target): Promise<Outcome> {
  const check = await plan.parent.check(target, job.generation, Boolean(job.parentsDone))

  if (check === 'superseded') {
    await advance(job._id, token, job.state, 'superseded')

    return { state: 'superseded' }
  }
  if (check !== 'ok') return { state: 'held', reason: 'parent_missing', detail: check }
  switch (job.state) {
    case 'discover':
      for (const domain of plan.domains)
        if (!(await savedManifest(job._id, domain.name)))
          await saveManifest(job._id, token, domain.name, await domain.discover(target))
      break
    case 'block':
      for (const domain of plan.domains) {
        const wait = await domain.block?.(target, (await savedManifest(job._id, domain.name))!)

        if (wait) return { state: 'held', reason: wait as HoldReason }
      }
      break
    case 'external': {
      const waiting = await unconfirmed(target, plan, job, token)

      if (waiting.length)
        return {
          state: 'held',
          reason: 'waiting_provider',
          detail: [...new Set(waiting)].join(','),
        }
      break
    }
    case 'children': {
      for (const domain of plan.domains)
        await domain.erase(target, (await savedManifest(job._id, domain.name))!)
      const left = await residue(target, plan, job, false)
      const open = left['account-teams.children'] ?? 0

      if (open && sum(left) === open + (left['account-teams.owned'] ?? 0))
        return { state: 'held', reason: 'waiting_children', detail: String(open) }
      if (sum(left))
        return { state: 'held', reason: 'residue', detail: Object.keys(left).join(',') }
      break
    }
    case 'parents':
      if (plan.pending.length)
        return { state: 'held', reason: 'pending_domains', detail: plan.pending.join(',') }
      await plan.parent.erase(target, job.generation)
      await jobs().updateOne(
        { _id: job._id, 'lease.token': token },
        { $set: { parentsDone: true } },
      )
      break
    case 'verify':
      return verify(job, token, plan, target)
    case 'done':
    case 'superseded':
      return { state: job.state }
  }
  const next = NEXT[job.state]!

  await advance(job._id, token, job.state, next)

  return { state: next }
}

const NEXT: Partial<Record<Job['state'], Job['state']>> = {
  discover: 'block',
  block: 'external',
  external: 'children',
  children: 'parents',
  parents: 'verify',
}

/** The barrier: no effect waiting, no row left, nothing pending. Only then the receipt. */
async function verify(job: Job, token: string, plan: Plan, target: Target): Promise<Outcome> {
  const waiting = await unconfirmed(target, plan, job, null)
  const left = await residue(target, plan, job, true)

  if (waiting.length || sum(left) || plan.pending.length)
    return {
      state: 'held',
      reason: 'residue',
      detail: [...waiting, ...Object.keys(left)].join(','),
    }
  const counts: Record<string, Record<string, number>> = {}

  for await (const manifest of manifests().find({ jobId: job._id }))
    counts[manifest.domain] = manifest.counts
  const { modifiedCount } = await jobs().updateOne(
    { _id: job._id, 'lease.token': token, state: 'verify' },
    {
      $set: {
        state: 'done',
        covered: plan.domains.map((domain) => domain.name),
        receipt: { at: target.now, counts },
        updatedAt: target.now,
      },
      $unset: { hold: '' },
    },
  )

  if (!modifiedCount) throw new LostLease(job._id)
  // The receipt keeps the counts; the ids go with the work.
  await manifests().deleteMany({ jobId: job._id })

  return { state: 'done' }
}

/** Takes the job and moves it as far as it can go in this run. */
export async function runJob(id: string, plan: Plan, now: Date): Promise<Outcome> {
  const token = await claimJob(id, now)

  if (!token) return { state: 'held', reason: 'retry', detail: 'leased' }
  try {
    for (;;) {
      const job = (await jobs().findOne({ _id: id }))!
      const target: Target = {
        kind: job.kind,
        id: job.identity,
        oid: new ObjectId(job.identity),
        jobId: id,
        now,
      }
      const outcome = await step(job, token, plan, target).catch(
        async (error: unknown): Promise<Outcome> => {
          if (error instanceof LostLease) throw error
          logError('mexerica.origin_erasure.step_failed', error, { state: job.state })

          return { state: 'held', reason: 'retry' }
        },
      )

      if (outcome.state === 'held') {
        await holdJob(job, token, outcome.reason!, now, outcome.detail)

        return outcome
      }
      if (outcome.state === 'done' || outcome.state === 'superseded') return outcome
    }
  } finally {
    await releaseJob(id, token)
  }
}
