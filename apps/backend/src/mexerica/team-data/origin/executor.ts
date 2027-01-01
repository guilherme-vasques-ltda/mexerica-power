// Runs one erasure job through its steps (MEP-183): discover, block, external, children, parents,
// verify. Each step resumes from what was saved: a run that stops anywhere is picked up by the
// next, on any replica, without memory. Anything not confirmed holds the job, never the receipt.
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'

import { anonymize } from './anonymize'

import {
  BLOCKED,
  LostLease,
  Superseded,
  ackEffect,
  advance,
  claimJob,
  fieldKey,
  holdJob,
  jobs,
  manifests,
  releaseJob,
  saveManifest,
  forgetManifest,
  savedManifest,
  whileHeld,
} from './store'

import type { HoldReason, Job } from './store'
import type { Plan, Target } from './types'
import type { ClientSession } from 'mongodb'

/** Times one run may find a job's data again; past it, the job waits for a later run. */
const MAX_ROUNDS = 5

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

/**
 * Runs a destructive batch in one transaction that first writes the job under this run's lease and
 * checks the generation again: a run that lost either destroys nothing.
 */
function destroy(job: Job, token: string, plan: Plan, target: Target) {
  return (body: (session: ClientSession) => Promise<void>) =>
    whileHeld(job._id, token, async (session) => {
      const check = await plan.parent.check(
        target,
        job.generation,
        Boolean(job.parentsDone),
        session,
      )

      if (check === 'superseded') throw new Superseded()
      if (check !== 'ok') throw new Error(`The job's parent is not ready: ${check}`)
      if (!(await plan.parent.fence(target, job.generation, Boolean(job.parentsDone), session)))
        throw new Superseded()
      await body(session)
    })
}

/** A domain with no manifest yet, such as one added while the job was under way. */
async function undiscovered(job: Job, plan: Plan) {
  for (const domain of plan.domains) if (!(await savedManifest(job._id, domain.name))) return true

  return false
}

/** Something a manifest does not name appeared: that domain is found again, from discover. */
async function foundAgain(job: Job, token: string, plan: Plan, target: Target) {
  for (const { name, stale } of plan.domains)
    if (await stale?.(target, (await savedManifest(job._id, name))!))
      await forgetManifest(job._id, token, name)

  return undiscovered(job, plan)
}

async function step(job: Job, token: string, plan: Plan, target: Target): Promise<Outcome> {
  const check = await plan.parent.check(target, job.generation, Boolean(job.parentsDone))

  if (check === 'superseded') {
    await advance(job._id, token, job.state, 'superseded')

    return { state: 'superseded' }
  }
  if (check !== 'ok') return { state: 'held', reason: 'parent_missing', detail: check }
  const destroying = destroy(job, token, plan, target)

  // Once every block held, the person stops being identifiable, whatever the job still waits for.
  if (BLOCKED.includes(job.state)) await anonymize(job, token, plan.parent, target, destroying)
  // Nothing goes on, the parent least of all, while a domain has not found what it erases.
  if (job.state !== 'discover' && (await undiscovered(job, plan))) {
    await advance(job._id, token, job.state, 'discover')

    return { state: 'discover' }
  }
  switch (job.state) {
    case 'discover':
      for (const domain of plan.domains)
        if (!(await savedManifest(job._id, domain.name)))
          await saveManifest(job._id, token, domain.name, await domain.discover(target))
      break
    case 'block':
      for (const domain of plan.domains) {
        if (!domain.block) continue
        const manifest = (await savedManifest(job._id, domain.name))!
        let wait: string | undefined

        await destroying(async (session) => {
          wait = (await domain.block!(target, manifest, session)) ?? undefined
        })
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
      for (const domain of plan.domains) {
        const manifest = (await savedManifest(job._id, domain.name))!

        await destroying((session) => domain.erase(target, manifest, session))
      }
      if (await foundAgain(job, token, plan, target)) return { state: 'children' }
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
      // The parent and the mark that it went are one write: a crash between them cannot leave a
      // job that finds its parent missing.
      await destroying(async (session) => {
        await plan.parent.erase(target, job.generation, session)
        await jobs().updateOne({ _id: job._id }, { $set: { parentsDone: true } }, { session })
      })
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

/** The barrier: nothing new, no effect waiting, no row left or pending. Only then the receipt. */
async function verify(job: Job, token: string, plan: Plan, target: Target): Promise<Outcome> {
  if (await foundAgain(job, token, plan, target)) return { state: 'verify' }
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
  // The receipt, the request it completes and the manifests' ids go together: the receipt keeps
  // the counts, and no personal reference outlives it.
  await destroy(
    job,
    token,
    plan,
    target,
  )(async (session) => {
    const { modifiedCount } = await jobs().updateOne(
      { _id: job._id, state: 'verify' },
      {
        $set: {
          state: 'done',
          covered: plan.domains.map((domain) => domain.name),
          receipt: { at: target.now, counts },
          updatedAt: target.now,
        },
        $unset: { hold: '' },
      },
      { session },
    )

    if (!modifiedCount) throw new LostLease(job._id)
    await plan.parent.complete?.(target, job.generation, session)
    await manifests().deleteMany({ jobId: job._id }, { session })
  })

  return { state: 'done' }
}

/** Takes the job and moves it as far as it can go in this run. */
export async function runJob(id: string, plan: Plan, now: Date): Promise<Outcome> {
  const token = await claimJob(id, now)

  if (!token) return { state: 'held', reason: 'retry', detail: 'leased' }
  try {
    for (let rounds = 0; ;) {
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
          if (error instanceof Superseded) {
            await advance(job._id, token, job.state, 'superseded')

            return { state: 'superseded' }
          }
          logError('mexerica.origin_erasure.step_failed', error, { state: job.state })

          return { state: 'held', reason: 'retry' }
        },
      )

      if (outcome.state === 'discover' && ++rounds > MAX_ROUNDS)
        Object.assign(outcome, { state: 'held', reason: 'retry', detail: 'found_again' })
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
