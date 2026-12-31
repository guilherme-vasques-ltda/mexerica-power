// The link itself: who may see its name, and changing it.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { accountOfRef } from '../linear/account-handle'
import { resolveAccountRef } from '../linear/grants'

import { ORGANIZATION_QUERY, PROJECT_NAME_QUERY, TEAM_NAME_QUERY } from './queries'
import { issueNotFound, withSession } from './session'
import { findIssueLink, prepareIssueLinks, projectIssueLinks } from './store'
import { consentFor, saveConsent } from './sync-store'
import { makeDue } from './sync-wake'
import { viewerAccount } from './viewer'

import type { LinkInput } from './input'
import type { LinearSession, ProjectSeen } from './session'
import type { IssueScope, IssueSync, ProjectIssueLink } from './store'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'

export type LinkAccess = 'ok' | 'none' | 'reconnect' | 'unavailable'
export type LinkPlace = { teamId: string; projectId: string }

const changed = () =>
  new AppError(409, 'project_changed', 'The project changed elsewhere; refresh and retry')

const sameScope = (a: IssueScope, b: IssueScope) =>
  a.kind === b.kind && (a.kind === 'all' || (b.kind !== 'all' && a.id === b.id))

/** The scope's name and organization, as this account sees them. */
async function describeScope(session: LinearSession, scope: IssueScope) {
  if (scope.kind === 'all') {
    const data = await session.read<{ organization: { id: string; name: string } }>(
      ORGANIZATION_QUERY,
    )

    const { id, name } = data.organization

    return { orgId: id, name, organization: name }
  }
  const data = await session.read<{
    organization: { id: string; name: string }
    team?: ({ name: string; visibility?: string } & ProjectSeen) | null
    project?: ({ name: string } & ProjectSeen) | null
  }>(scope.kind === 'team' ? TEAM_NAME_QUERY : PROJECT_NAME_QUERY, { id: scope.id })
  const found = data[scope.kind]
  const shown =
    scope.kind === 'team' ? session.visible(data.team) : session.visibleProject(data.project)

  if (!found || !shown) throw issueNotFound()

  return { orgId: data.organization.id, name: found.name, organization: data.organization.name }
}

const ACCESS_OF: Partial<Record<string, LinkAccess>> = {
  linear_reconnect: 'reconnect',
  linear_not_found: 'none',
}

async function seen(owner: Owner, link: ProjectIssueLink, fetch?: LinearFetch) {
  try {
    const account = await viewerAccount(owner, link.orgId)

    if (!account) return { access: 'none' as const, name: null }
    const { name, organization } = await withSession(account, link.orgId, fetch, (session) =>
      describeScope(session, link.scope),
    )

    return { access: 'ok' as const, name, organization, own: account.source !== 'workspace' }
  } catch (error) {
    if (!(error instanceof AppError) || !error.code.startsWith('linear_')) throw error

    return { access: ACCESS_OF[error.code] ?? 'unavailable', name: null }
  }
}

/** Without access the answer says only that there is a link, and why it cannot be seen. */
export async function readLink(
  owner: Owner,
  place: LinkPlace,
  canEdit: boolean,
  fetch?: LinearFetch,
) {
  const link = await findIssueLink(place.teamId, place.projectId)

  if (!link) return { linked: false, access: 'none' as LinkAccess, canEdit }
  const { access, name, organization, own } = await seen(owner, link, fetch)

  if (access !== 'ok') return { linked: true, access, canEdit }
  const consent = await consentFor({ ...place, userId: owner.userId }, link.generation)

  return {
    linked: true,
    access,
    canEdit,
    canWrite: own === true && owner.teamRole !== 'VIEWER',
    consent: consent ? (consent.allowed ? 'yes' : 'no') : 'unset',
    link: {
      kind: link.scope.kind,
      id: link.scope.kind === 'all' ? null : link.scope.id,
      name,
      organization,
      revision: link.revision,
      generation: link.generation,
      sync: link.sync,
    },
  }
}

export async function saveLink(
  owner: Owner,
  place: LinkPlace,
  input: LinkInput,
  fetch?: LinearFetch,
) {
  const account = accountOfRef(owner, await resolveAccountRef(owner, input.accountId))
  const { orgId } = await withSession(account, null, fetch, (session) =>
    describeScope(session, input.scope),
  )
  const now = new Date()

  await prepareIssueLinks()
  const change = { orgId, scope: input.scope, linkedBy: owner.userId, updatedAt: now }

  // Whoever makes or retargets a link agrees to it by doing so.
  const agree = (generation: string) =>
    saveConsent({ ...place, userId: owner.userId }, generation, true)

  if (input.expectedRevision !== undefined) {
    const at = { ...place, revision: input.expectedRevision }
    const before = await projectIssueLinks().findOne(at)

    if (!before) throw changed()
    const retargeted = before.orgId !== orgId || !sameScope(before.scope, input.scope)
    const generation = retargeted ? randomUUID() : null
    const saved = await projectIssueLinks().updateOne(at, {
      $set: { ...change, ...(generation ? { generation } : {}) },
      $inc: { revision: 1 },
    })

    if (saved.matchedCount === 0) throw changed()
    if (generation) await agree(generation)

    return
  }
  const generation = randomUUID()

  try {
    await projectIssueLinks().insertOne({
      ...place,
      ...change,
      provider: 'linear',
      sync: { enabled: true, createIssue: true },
      revision: 1,
      generation,
      createdAt: now,
    })
  } catch (error) {
    if ((error as { code?: unknown }).code === 11000) throw changed()
    throw error
  }
  await agree(generation)
}

const creates = (sync: IssueSync) => sync.enabled && sync.createIssue

export async function saveSync(place: LinkPlace, sync: IssueSync, expectedRevision: number) {
  const at = { ...place, revision: expectedRevision }
  const before = await projectIssueLinks().findOne(at)

  if (!before) throw changed()
  const now = new Date()
  const switchedOn = creates(sync) && !creates(before.sync)
  const saved = await projectIssueLinks().updateOne(at, {
    $set: { sync, updatedAt: now, ...(switchedOn ? { createSince: now } : {}) },
    $inc: { revision: 1 },
  })

  if (saved.matchedCount === 0) throw changed()
  await makeDue({ teamId: place.teamId, projectId: place.projectId })
}
