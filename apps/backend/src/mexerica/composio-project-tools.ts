import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { composioConnections } from './composio-connections'
import { currentMembership } from './composio-departure-marks'
import {
  configuredPersonalKeyId,
  redactPersonalKeyError,
  requirePersonalKeyMasking,
  waitsForRestrictedDispatch,
} from './composio-personal-key'
import { isMcpOnlyCatalogToolkit, projectBraveWebResult } from './connector-query-tools'

import type { ComposioConnection, Request } from './composio-connections'

const projectId = z.string().regex(/^[1-9]\d{0,19}$/u)
const organization = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
const region = z.enum(['us', 'eu'])

export const composioProject = z.discriminatedUnion('toolkit', [
  z.strictObject({ toolkit: z.literal('sentry'), organization, projectId }),
  z.strictObject({ toolkit: z.literal('posthog'), region, projectId }),
])

export type ComposioProject = z.infer<typeof composioProject>

const tools = {
  sentry: {
    slug: 'SENTRY_ACCESS_PROJECT_INFORMATION',
    version: '20261116_00',
  },
  posthog: {
    slug: 'POSTHOG_RETRIEVE_PROJECT_INSIGHTS_WITH_PAGINATION',
    version: '20261124_00',
  },
} as const

export const projectToolkit = (toolkit: string) => toolkit === 'sentry' || toolkit === 'posthog'

export function trustedProject(connection: ComposioConnection) {
  const parsed = composioProject.safeParse(connection.projectBinding?.project)

  return connection.projectCandidate &&
    connection.projectBinding?.revision &&
    parsed.success &&
    parsed.data.toolkit === connection.toolkit
    ? parsed.data
    : undefined
}

export const canDispatchCatalogConnection = (connection: ComposioConnection, scoped: boolean) =>
  projectToolkit(connection.toolkit)
    ? scoped && Boolean(trustedProject(connection)) && hasCurrentProjectConfig(connection)
    : !waitsForRestrictedDispatch(connection.toolkit) && connection.toolkit !== 'sentry_mcp'

export const hasCurrentProjectConfig = (connection: ComposioConnection) =>
  connection.toolkit !== 'posthog' ||
  configuredPersonalKeyId(config.byos.mexericaComposioPersonalKeyConfigs, 'posthog') ===
    connection.authConfigId

export const isRestrictedCatalogToolkit = (toolkit: string) =>
  projectToolkit(toolkit) ||
  waitsForRestrictedDispatch(toolkit) ||
  toolkit === 'sentry_mcp' ||
  isMcpOnlyCatalogToolkit(toolkit)

export const projectToolSlug = (project: ComposioProject) => tools[project.toolkit].slug

const sentryArguments = z.strictObject({
  organization_id_or_slug: organization.optional(),
  project_id_or_slug: projectId.optional(),
})
const posthogArguments = z.strictObject({
  project_id: projectId.optional(),
  limit: z.number().int().min(1).max(25).optional(),
  offset: z.number().int().min(0).max(1000).optional(),
})

export function projectAction(
  binding: ComposioProject,
  slug: string,
  args: Record<string, unknown>,
) {
  const tool = tools[binding.toolkit]

  if (slug !== tool.slug) throw projectActionDenied()
  if (binding.toolkit === 'sentry') {
    const parsed = sentryArguments.safeParse(args)

    if (
      !parsed.success ||
      !matches(parsed.data.organization_id_or_slug, binding.organization) ||
      !matches(parsed.data.project_id_or_slug, binding.projectId)
    )
      throw projectActionDenied()

    return {
      ...tool,
      arguments: {
        organization_id_or_slug: binding.organization,
        project_id_or_slug: binding.projectId,
      },
    }
  }
  const parsed = posthogArguments.safeParse(args)

  if (!parsed.success || !matches(parsed.data.project_id, binding.projectId)) {
    throw projectActionDenied()
  }

  return {
    ...tool,
    arguments: {
      project_id: binding.projectId,
      limit: parsed.data.limit ?? 1,
      offset: parsed.data.offset ?? 0,
      format: 'json',
    },
  }
}

const matches = (actual: string | undefined, expected: string) =>
  actual === undefined || actual === expected

const projectActionDenied = () =>
  new AppError(403, 'connection_policy_denied', 'This action is not allowed for the bound project')

export async function verifyProjectAccount(
  request: Request,
  connection: ComposioConnection,
  project: ComposioProject,
) {
  if (project.toolkit === 'posthog') await requirePersonalKeyMasking(request)
  const row = await request<{
    status?: string
    user_id?: string
    toolkit?: { slug?: string }
    auth_config?: { id?: string }
    state?: { val?: { region?: unknown } }
  }>('GET', `/connected_accounts/${encodeURIComponent(connection.composioAccountId)}`).catch(
    (error: unknown) => {
      throw redactPersonalKeyError(error)
    },
  )

  return (
    row?.status === 'ACTIVE' &&
    row.user_id === connection.composioUserId &&
    row.toolkit?.slug === project.toolkit &&
    row.auth_config?.id === connection.authConfigId &&
    (project.toolkit !== 'posthog' || row.state?.val?.region === project.region)
  )
}

export async function executeProjectAction(
  request: Request,
  connection: ComposioConnection,
  action: { slug: string; version: string; arguments: Record<string, unknown> },
) {
  const result = await request<{ successful?: boolean; data?: unknown }>(
    'POST',
    `/tools/execute/${encodeURIComponent(action.slug)}`,
    {
      connected_account_id: connection.composioAccountId,
      user_id: connection.composioUserId,
      arguments: action.arguments,
      version: action.version,
    },
  ).catch((error: unknown) => {
    throw redactPersonalKeyError(error)
  })

  const data = result?.successful === true ? result.data : null

  return {
    successful: result?.successful,
    data: connection.toolkit === 'brave_search' ? projectBraveWebResult(data) : data,
  }
}

export async function bindComposioProject(
  request: Request,
  args: { teamId: string; userId: string; id: string; project: ComposioProject },
) {
  if (!ObjectId.isValid(args.id)) throw projectActionDenied()
  const filter = {
    _id: new ObjectId(args.id),
    teamId: args.teamId,
    userId: args.userId,
    toolkit: args.project.toolkit,
    projectCandidate: true as const,
    status: 'active' as const,
    projectBinding: { $exists: false },
  }
  const connection = await composioConnections().findOne(filter)

  const current = async (row: ComposioConnection) =>
    (await currentMembership(args.teamId, args.userId))(row)

  // Before the first request to the provider, and again right before the query: a
  // departure during the account check still stops it.
  if (
    !connection ||
    !hasCurrentProjectConfig(connection) ||
    !(await current(connection)) ||
    !(await verifyProjectAccount(request, connection, args.project)) ||
    !(await current(connection))
  ) {
    throw projectActionDenied()
  }
  const result = await executeProjectAction(
    request,
    connection,
    projectAction(args.project, projectToolSlug(args.project), {}),
  )

  if (result?.successful !== true) throw projectActionDenied()
  const updated = await composioConnections().findOneAndUpdate(
    {
      ...filter,
      composioAccountId: connection.composioAccountId,
      authConfigId: connection.authConfigId,
    },
    {
      $set: {
        projectBinding: { revision: randomUUID(), project: args.project },
        updatedAt: new Date(),
      },
    },
    { returnDocument: 'after' },
  )

  if (!updated) throw projectActionDenied()

  return updated
}
