// Does it really help, mounted at /teams/:teamId/mexerica-skill-trial. The person's own AI answers
// only after they ask for it in the app, in a session without tools. An old server answers 404 and
// the Skills page shows nothing new.
import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { config } from '@/config'
import { runtimeLabel } from '@/lib/claude-code-preview/runtime-provider'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { interviewsLeft } from '../bot-interview/access'
import { ENGINE } from '../engine/report'
import { appSessionGate, scopeOf } from '../skill-packs/scope-gates'
import { skillPackageDigest } from '../skill-validation/scan'

import { trialDeps } from './deps'
import { drawSide, runTrial } from './run'
import {
  claimStopped,
  insertTrial,
  markAnswer,
  newestTrial,
  readTrial,
  saveSpent,
  stopTrial,
} from './store'
import { readUsage, waitForSpent } from './usage'
import { trialView } from './view'

import type { ScopeContext, ScopeVariables } from '../skill-packs/scope-gates'
import type { TrialDeps } from './deps'
import type { TrialDoc } from './store'

type Ai = Awaited<ReturnType<TrialDeps['ais']>>[number]

/** Which AI and on which computer; the built-in one is already called by its connection. */
function aiName({ connection, instance: { provider, local } }: Ai) {
  if (provider === ENGINE) return connection.label

  return [local.agentLabel ?? runtimeLabel(provider), local.deviceLabel].filter(Boolean).join(' · ')
}

/** Three requests, each answered twice: what the person is told before they ask. */
const REQUESTS = 3
const PROMPT_CHARS = 2_000
const SKILL_CHARS = 60_000

const skillName = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/u)
const inPath = zv('param', z.object({ name: skillName }))
const one = zv('param', z.object({ name: skillName, id: z.guid() }))
const startBody = zv(
  'json',
  z
    .object({
      id: z.guid(),
      runtimeId: z.string().min(1).max(300),
      requests: z.array(z.string().trim().min(1).max(PROMPT_CHARS)).length(REQUESTS),
    })
    .strict(),
)
const markBody = zv(
  'json',
  z
    .object({
      index: z
        .number()
        .int()
        .min(0)
        .max(REQUESTS - 1),
      side: z.enum(['a', 'b']),
      right: z.boolean(),
    })
    .strict(),
)

const switchedOn = createMiddleware(async (_c, next) => {
  if (!config.mexericaSkillTrial) throw new AppError(404, 'not_found', 'Not found')
  await next()
})
const notFound = () => new AppError(404, 'not_found', 'Not found')
const busy = () =>
  new AppError(409, 'skill_trial_running', 'Another test is still running. Wait for it or stop it.')
const changed = () =>
  new AppError(409, 'skill_trial_changed', 'The skill changed. Start the test again.')

export function createSkillTrialRoutes(deps: TrialDeps = trialDeps) {
  const app = new Hono<{ Variables: ScopeVariables }>()
  // The runs on this server, so a stop also stops the AI.
  const running = new Map<string, AbortController>()
  const ownerOf = (c: ScopeContext, name: string) => ({
    userId: c.get('userId'),
    teamId: c.get('teamId'),
    scope: scopeOf(c),
    name,
  })

  type Owner = ReturnType<typeof ownerOf>

  /** The skill as an Agent gets it now: one that was stopped or waits for approval has none. */
  async function skillOf({ scope, name }: Owner) {
    const files = await deps.files(scope, name)
    const text = files?.get('SKILL.md')?.toString()

    if (!files || !text?.trim())
      throw new AppError(409, 'skill_trial_unavailable', 'Agents do not get this skill now')
    if (text.length > SKILL_CHARS)
      throw new AppError(409, 'skill_trial_too_long', 'This skill is too long for a test')

    return { text, digest: skillPackageDigest(files), otherFiles: files.size - 1 }
  }

  async function aiOf({ teamId, userId }: Owner, runtimeId: string) {
    const found = (await deps.ais(teamId, userId)).find(
      ({ connection }) => connection.runtimeId === runtimeId,
    )

    if (!found)
      throw new AppError(409, 'skill_trial_ai_unavailable', 'This AI is not available now')

    return found
  }

  const view = async (owner: Owner, id: string) => {
    const row = await readTrial(owner, id)

    if (!row) throw notFound()

    return { item: trialView(row) }
  }

  function run(owner: Owner, row: TrialDoc, skill: string) {
    const stop = new AbortController()
    const { teamId, userId } = owner
    const usageNow = async () =>
      readUsage(
        (await deps.ais(teamId, userId)).find(
          ({ connection }) => connection.runtimeId === row.runtimeId,
        )?.instance,
      )

    running.set(row._id, stop)
    // A failed write leaves the run without a heartbeat; a later read releases it as stopped.
    void runTrial(row, skill, deps.ask(row), stop)
      .finally(() => {
        if (running.get(row._id) === stop) running.delete(row._id)
      })
      .then(async (answered) => {
        if (!answered || row.before.length === 0) return
        await saveSpent(row._id, await waitForSpent(row.before, Date.now(), usageNow, deps.pause))
      })
      .catch(() => {})
  }

  app.use('*', switchedOn)
  app.get('/capabilities', (c) => c.json({ skillTrial: 1 }))
  app.use('*', appSessionGate('skill tests'))

  app.get('/skills/:name', inPath, async (c) => {
    const owner = ownerOf(c, c.req.valid('param').name)
    const [skill, ais, newest] = await Promise.all([
      skillOf(owner),
      deps.ais(owner.teamId, owner.userId),
      newestTrial(owner),
    ])

    return c.json({
      ais: ais.map((ai) => ({
        runtimeId: ai.connection.runtimeId,
        label: aiName(ai),
        provider: ai.instance.provider,
      })),
      otherFiles: skill.otherFiles,
      ...(newest && { item: trialView(newest), changed: newest.digest !== skill.digest }),
    })
  })

  app.post('/skills/:name', inPath, startBody, async (c) => {
    const owner = ownerOf(c, c.req.valid('param').name)
    const { id, runtimeId, requests } = c.req.valid('json')
    const same = await readTrial(owner, id)

    if (same) return c.json({ item: trialView(same) })
    const [{ text, digest }, chosen] = await Promise.all([skillOf(owner), aiOf(owner, runtimeId)])

    // Refused whole rather than left halfway.
    if (!(await interviewsLeft(owner.userId, REQUESTS * 2)))
      throw new AppError(429, 'skill_trial_limit', 'Too many tests today. Try again tomorrow.')
    const { connection, instance } = chosen
    const [model] = connection.models
    const now = new Date()
    const opened = await insertTrial({
      _id: id,
      ...owner,
      digest,
      runtimeId,
      ai: aiName(chosen),
      ...(model && { model }),
      status: 'running',
      cases: requests.map((prompt) => ({
        prompt,
        withSide: (deps.newSide ?? drawSide)(),
        answers: {},
        right: {},
      })),
      before: (await readUsage(instance))?.windows ?? [],
      runId: randomUUID(),
      heartbeatAt: now,
      createdAt: now,
    })

    if (!opened) throw busy()
    if (opened.created) run(owner, opened.row, text)

    return c.json({ item: trialView(opened.row) }, opened.created ? 202 : 200)
  })

  app.get('/skills/:name/:id', one, async (c) => {
    const { name, id } = c.req.valid('param')

    return c.json(await view(ownerOf(c, name), id))
  })

  app.post('/skills/:name/:id/stop', one, async (c) => {
    const { name, id } = c.req.valid('param')
    const owner = ownerOf(c, name)

    await stopTrial(owner, id)
    const stopped = await view(owner, id)

    running.get(id)?.abort()

    return c.json(stopped)
  })

  app.post('/skills/:name/:id/resume', one, async (c) => {
    const { name, id } = c.req.valid('param')
    const owner = ownerOf(c, name)
    const row = await readTrial(owner, id)

    if (!row) throw notFound()
    if (row.status !== 'stopped') return c.json({ item: trialView(row) })
    const { text, digest } = await skillOf(owner)

    if (digest !== row.digest) throw changed()
    await aiOf(owner, row.runtimeId)
    const claimed = await claimStopped(owner, id, randomUUID())

    // Taken by the same request sent twice, or another test of this person is running.
    if (!claimed) {
      const now = await view(owner, id)

      if (now.item.status === 'stopped') throw busy()

      return c.json(now)
    }
    run(owner, claimed, text)

    return c.json({ item: trialView(claimed) }, 202)
  })

  app.post('/skills/:name/:id/marks', one, markBody, async (c) => {
    const { name, id } = c.req.valid('param')
    const owner = ownerOf(c, name)

    if (!(await markAnswer(owner, id, c.req.valid('json')))) {
      await view(owner, id)
      throw new AppError(409, 'conflict', 'This answer cannot be marked.')
    }

    return c.json(await view(owner, id))
  })

  return app
}
