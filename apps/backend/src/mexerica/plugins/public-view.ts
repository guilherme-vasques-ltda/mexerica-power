// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the app and the Bots are shown of a saved plan or connection.
import { laterProviders } from './contract'

import type { Provider } from './adapter'
import type { Connection, Destination, Plan, RecordPlan } from './contract'

export const publicPlan = ({
  id,
  revision,
  sessionId,
  botId,
  project,
  state,
  steps,
  createdAt,
  action,
  readOverview,
  sentByRule,
  heldBy,
}: RecordPlan): Plan => ({
  id,
  revision,
  sessionId,
  botId,
  project,
  state,
  steps: steps.map(({ stopRequested: _stopRequested, unconfirmed: _unconfirmed, ...step }) => ({
    ...step,
    ...(state === 'closed' && step.status === 'unknown' && !step.checked ? { ask: true } : {}),
  })),
  createdAt,
  ...(action ? { action } : {}),
  ...(readOverview ? { readOverview } : {}),
  ...(sentByRule ? { sentByRule } : {}),
  ...(heldBy ? { heldBy } : {}),
})

/** An app sees a later service's connections only when it named it; a Bot sees only what it was granted. */
export const visibleTo = (
  c: Connection,
  known: readonly Provider[],
  offered: readonly Provider[],
  botId?: string,
) =>
  (!laterProviders.includes(c.target.provider) || known.includes(c.target.provider)) &&
  (!botId || (offered.includes(c.target.provider) && Object.hasOwn(c.grants, botId)))

/** What this server's version of a service does beyond the saved actions. */
const announced: Partial<Record<Provider, Destination['actions']>> = {
  cursor: ['steer'],
  devin: ['resume'],
}

export const publicDestination = ({
  id,
  name,
  target,
  detail,
  grants,
  actions,
  overview,
  mexericaProjectId,
  auto,
}: Connection): Destination => ({
  id,
  name,
  target,
  detail,
  grants,
  actions: actions.includes('followUp')
    ? [...actions, ...(announced[target.provider] ?? [])]
    : actions,
  ...(overview?.length ? { overview } : {}),
  ...(mexericaProjectId ? { mexericaProjectId } : {}),
  ...(auto && Object.keys(auto).length ? { auto } : {}),
})
