// Team skill approval (MEP-1310), mounted at /teams/:teamId/mexerica-skill-approval. On
// unless MEXERICA_SKILL_APPROVAL=false; announced on /capabilities, so an app asks before
// showing it and a server without it answers 404. Any member reads the policy and the queue;
// only an administrator in the app changes the policy, approves or declines: a CLI token, a
// Bot or a task is refused, so no Bot ever approves a skill.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { getReadableConversation } from '@/lib/agent/db/conversations'
import {
  deleteSkillByName,
  putSkillObjects,
  skillObjectKeyForName,
  teamSkillsScope,
} from '@/lib/agent/skill-store/service'
import {
  listSkillPackageObjects,
  requireSkillsStore,
  scopeRelativeKey,
} from '@/lib/agent/skill-store/service/shared'
import { skillObjectKey } from '@/lib/agent/skill-store/scope'
import { skillSnapshotChanged, sameSkillEtags } from '@/mexerica/skill-validation/store-snapshot'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'

import { appSessionGate, requireTeamAdmin } from '../skill-packs/scope-gates'
import { holdLocalSkillEdit } from '../skill-packs/stored-origins'

import { dropKept, editView, keptKey } from './edits'
import { skillApprovalEnabled, skillApprovalStore } from './gate'
import { SKILL_POLICIES, skillRevision } from './policy'
import { conversationProposals } from './proposals'
import { proposeRestore } from './restore'

import type { ScopeContext, ScopeVariables as Variables } from '../skill-packs/scope-gates'
import type { HeldEdit } from './policy'
import type { SkillApprovalStore } from './store'

/** What this server supports, the key present only when on: an old app reads nothing. */
export const skillApprovalCapabilities = (enabled: boolean) =>
  enabled ? { skillApproval: 1, policies: [...SKILL_POLICIES] } : {}

export type SkillPackageFile = { key: string; size: number; etag: string }

export type SkillApprovalRouteDeps = {
  enabled: () => boolean
  store: () => SkillApprovalStore
  /** The files a skill has now, keys relative to the scope (`skills/<name>/…`). */
  files: (scope: string, name: string) => Promise<SkillPackageFile[]>
  /** Keeps pack and GitHub writes off the skill while it is decided. */
  hold: (scope: string, name: string, deleting: boolean) => Promise<AsyncDisposable>
  remove: (
    scope: string,
    name: string,
    userId: string,
    expectedEtags: Record<string, string>,
  ) => Promise<unknown>
  /** Writes a held change over the approved files it was reviewed against. */
  applyEdit: (
    scope: string,
    edit: HeldEdit,
    userId: string,
    expectedEtags: Record<string, string>,
  ) => Promise<unknown>
  /** Deletes the kept files of a held change once it is decided. */
  dropEdit: (scope: string, edit: HeldEdit) => Promise<void>
  /** Whether this team is in the pilot of the proposal card in conversations. */
  showsProposals: (teamId: string) => boolean
  canReadConversation: (sessionId: string, userId: string, teamId: string) => Promise<boolean>
  /** A file's text: the approved one, or with `kept` the one waiting beside it. */
  text: (scope: string, key: string, kept: boolean) => Promise<string>
}

/** Who decides: an administrator signed in to the app, as the decision routes require. */
const appAdmin = (userId: string) => ({ userId, source: 'desktop' as const, appSession: true })

export const skillApprovalRouteDeps: SkillApprovalRouteDeps = {
  enabled: skillApprovalEnabled,
  store: skillApprovalStore,
  files: async (scope, name) =>
    (await listSkillPackageObjects(requireSkillsStore(scope), scope, name)).map((object) => ({
      key: scopeRelativeKey(scope, object.key),
      size: object.size,
      etag: object.etag,
    })),
  hold: (scope, name, deleting) =>
    holdLocalSkillEdit(
      scope,
      deleting ? { name } : { key: skillObjectKeyForName(name, 'SKILL.md') },
    ),
  remove: (scope, name, userId, expectedEtags) =>
    deleteSkillByName(scope, name, { actor: appAdmin(userId) }, { expectedEtags }),
  applyEdit: async (scope, edit, userId, expectedEtags) => {
    const s3 = requireSkillsStore(scope)
    const writes = []

    for (const file of edit.changed)
      writes.push({
        key: file.key,
        body: await s3.getObjectBody(keptKey(scope, file.key), {
          ifMatch: file.etag,
          maxBytes: file.size,
        }),
      })

    return putSkillObjects(
      scope,
      writes,
      { actor: { ...appAdmin(userId), restoredFrom: edit.restoredFrom } },
      { expectedEtags, removeKeys: edit.removed.filter((key) => key in expectedEtags) },
    )
  },
  dropEdit: async (scope, edit) => {
    await dropKept(
      scope,
      edit.changed.map((file) => file.key),
    )
  },
  showsProposals: (teamId) => {
    const teams = config.mexericaSkillApproval.changeCardTeams

    return teams.includes('*') || teams.includes(teamId)
  },
  canReadConversation: async (sessionId, userId, teamId) =>
    Boolean(await getReadableConversation(sessionId, userId, teamId)),
  text: async (scope, key, kept) => {
    const body = await requireSkillsStore(scope).getObjectBody(
      kept ? keptKey(scope, key) : skillObjectKey(scope, key),
    )

    return body.toString('utf8')
  },
}

const policySchema = z.object({ policy: z.enum(SKILL_POLICIES) })
const decisionSchema = z.object({
  name: z.string().trim().min(1).max(100),
  /** The version the administrator reviewed, as the queue sent it. */
  revision: z.string().regex(/^[0-9a-f]{64}$/),
})

const proposalsSchema = z.object({ sessionId: z.string().trim().min(1).max(200) })

const requireAppSession = appSessionGate('skill approvals')
const requireAdmin = requireTeamAdmin

const teamIdOf = (c: ScopeContext) => parseObjectId(c.get('teamId'), 'teamId').toHexString()
const teamScopeOf = (c: ScopeContext) => teamSkillsScope(teamIdOf(c))

const etagsOf = (files: SkillPackageFile[]) =>
  Object.fromEntries(files.map((file) => [file.key, file.etag]))

export function createSkillApprovalRoutes(deps: SkillApprovalRouteDeps = skillApprovalRouteDeps) {
  const app = new Hono<{ Variables: Variables }>()

  app.get('/capabilities', (c) => c.json(skillApprovalCapabilities(deps.enabled())))

  app.use('*', async (c, next) => {
    if (!deps.enabled())
      throw new AppError(
        404,
        'mexerica_skill_approval_disabled',
        'This server does not support this',
      )
    await next()
  })

  app.get('/', async (c) => {
    const scope = teamScopeOf(c)
    const store = deps.store()
    const pending = []

    for (const skill of await store.held(scope)) {
      const files = await deps.files(scope, skill.name)

      // Deleted while it waited: nothing is left to decide.
      if (files.length === 0) continue
      const entry = {
        name: skill.name,
        requestedBy: skill.requestedBy,
        restoredFrom: skill.edit?.restoredFrom,
        byBot: skill.source === 'agent',
        requestedAt: skill.requestedAt.toISOString(),
      }

      pending.push(
        skill.edit
          ? { ...entry, kind: 'edit', ...editView(skill.edit, files) }
          : {
              ...entry,
              kind: 'new',
              files: files.map(({ key, size }) => ({ key, size })),
              revision: skillRevision(etagsOf(files)),
            },
      )
    }

    return c.json({
      policy: await store.policy(teamIdOf(c)),
      canDecide: c.get('teamRole') === 'ADMINISTRATOR',
      pending,
    })
  })

  app.get('/proposals', requireAppSession, zv('query', proposalsSchema), async (c) => {
    const teamId = teamIdOf(c)

    if (!deps.showsProposals(teamId))
      throw new AppError(
        404,
        'mexerica_skill_proposals_disabled',
        'This server does not support this',
      )
    const { sessionId } = c.req.valid('query')

    if (!(await deps.canReadConversation(sessionId, c.get('userId'), teamId)))
      throw new AppError(404, 'conversation_not_found', 'Conversation not found')
    c.header('Cache-Control', 'private, no-store')

    return c.json({ proposals: await conversationProposals(deps, teamScopeOf(c), sessionId) })
  })

  app.put('/policy', requireAdmin, requireAppSession, zv('json', policySchema), async (c) => {
    const { policy } = c.req.valid('json')

    await deps.store().setPolicy(teamIdOf(c), policy, c.get('userId'))

    return c.json({ policy })
  })

  const restoreSchema = z.object({
    name: decisionSchema.shape.name,
    base: z.number().int().positive(),
    revision: z.number().int().positive(),
  })

  app.post('/restore', requireAdmin, requireAppSession, zv('json', restoreSchema), async (c) => {
    const input = c.req.valid('json')
    const scope = teamScopeOf(c)

    await using _hold = await deps.hold(scope, input.name, false)

    return c.json(await proposeRestore(deps.store(), teamIdOf(c), scope, c.get('userId'), input))
  })

  const decide = (deleting: boolean) =>
    app.post(
      deleting ? '/decline' : '/approve',
      requireAdmin,
      requireAppSession,
      zv('json', decisionSchema),
      async (c) => {
        const { name, revision } = c.req.valid('json')
        const scope = teamScopeOf(c)
        const store = deps.store()

        await using _hold = await deps.hold(scope, name, deleting)
        const waiting = await store.waiting(scope, name)
        const edit = waiting?.edit
        const files = waiting ? await deps.files(scope, name) : []

        if (files.length === 0)
          throw new AppError(404, 'skill_not_pending', 'This skill is no longer waiting')
        if ((edit ? editView(edit, files).revision : skillRevision(etagsOf(files))) !== revision)
          throw new AppError(
            409,
            'skill_changed_since_review',
            'This skill changed; review it again',
          )
        if (
          edit?.restoredFrom &&
          !deleting &&
          !sameSkillEtags(
            etagsOf(files),
            Object.fromEntries(edit.base.map((file) => [file.key, file.etag])),
          )
        )
          throw skillSnapshotChanged()
        if (edit && !deleting) await deps.applyEdit(scope, edit, c.get('userId'), etagsOf(files))
        if (!edit && deleting) await deps.remove(scope, name, c.get('userId'), etagsOf(files))
        await store.release(scope, name)
        if (edit) await deps.dropEdit(scope, edit)

        return c.json({ name, decision: deleting ? 'declined' : 'approved' })
      },
    )

  decide(false)
  decide(true)

  return app
}
