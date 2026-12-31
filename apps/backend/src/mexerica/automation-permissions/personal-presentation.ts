import { AppError } from '@/lib/errors'

import {
  activePersonalOwner,
  currentPersonalGrants,
  ownedPersonalTrigger,
  personalContext,
} from './personal-context'
import {
  MAX_PERSONAL_INPUT,
  MAX_PERSONAL_OUTPUT,
  MAX_PERSONAL_ROWS,
  scopeChoices,
} from './personal-data'
import { personalGrants, recentPersonalRuns } from './personal-store'

import type { PersonalContext } from './personal-context'
import type { PermissionScope } from './store'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

const notFound = () => new AppError(404, 'not_found', 'Automation read access not found')

export function displayPersonalRoutine(context: PersonalContext) {
  return {
    model: context.routeId,
    automation: context.trigger.name,
    bot: context.bot.title,
    destination: context.destination.title,
  }
}

export async function listPersonalReadManagement(owner: Omit<PermissionScope, 'triggerId'>) {
  const rows = (await personalGrants(owner)).filter(({ scope }) => scope)
  const byTrigger = Map.groupBy(rows, ({ triggerId }) => triggerId)
  const entries = (
    await Promise.all(
      Array.from(byTrigger, async ([triggerId, grants]) => {
        const scope = { ...owner, triggerId }
        const trigger = await ownedPersonalTrigger(scope)

        if (!trigger) return []
        const live = await personalContext(scope)
        const current = new Set(await currentPersonalGrants(grants, live))

        return [
          {
            triggerId,
            title: trigger.name,
            grants: grants.map((grant) => ({
              area: grant.target,
              current: current.has(grant),
            })),
          },
        ]
      }),
    )
  ).flat()

  if (!(await activePersonalOwner(owner))) throw notFound()

  return { entries }
}

export async function presentPersonalRoutine(
  owner: PermissionScope,
  trigger: Pick<AgentTrigger, 'personalReads' | 'configRevision' | 'personalReadMaxDelayMinutes'>,
) {
  const [context, grants, history] = await Promise.all([
    personalContext(owner),
    personalGrants(owner),
    recentPersonalRuns(owner),
  ])
  const options = context ? await scopeChoices(context.dataOwner, context.areas) : null

  if (!(await activePersonalOwner(owner))) throw notFound()

  const versions = new Set(
    (await currentPersonalGrants(grants, context, options)).map(({ version }) => version),
  )

  return {
    maxDelayMinutes: (context?.trigger ?? trigger).personalReadMaxDelayMinutes ?? null,
    protectedMode: (context?.trigger ?? trigger).personalReads === true,
    editorRevision: (context?.trigger ?? trigger).configRevision ?? 0,
    context: context && {
      ...displayPersonalRoutine(context),
      basis: context.basis,
      areas: context.areas,
    },
    options,
    grants: grants.flatMap((grant) =>
      grant.scope
        ? [{ area: grant.target, scope: grant.scope, current: versions.has(grant.version) }]
        : [],
    ),
    history: history.map((run) => ({
      id: run._id.toHexString(),
      at: run.approvedAt.toISOString(),
      areas: run.areas,
      outcome:
        run.outcome === 'pending' && Date.now() - run.approvedAt.getTime() > 600_000
          ? 'failed'
          : run.outcome,
      ...(run.outcome === 'expired' ? { outcome: 'denied' as const, skippedForDelay: true } : {}),
      hasResult: run.outcome === 'read' && run.versions.every((version) => versions.has(version)),
    })),
    limits: { rows: MAX_PERSONAL_ROWS, input: MAX_PERSONAL_INPUT, output: MAX_PERSONAL_OUTPUT },
  }
}
