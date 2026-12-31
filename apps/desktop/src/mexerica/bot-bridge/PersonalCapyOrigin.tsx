import { Button } from '../../components/ui/button'
import { openInApp } from '../../app/workspace/openInApp'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { shortDate } from '../files/labels'

import { CAPY_CAPTAIN_PAGE } from './capy-page'
import { useCapy } from './personal-capy-queries'
import { openCaptain, selectCaptain } from './personal-capy-session'
import { usePersonalCapyScope } from './usePersonalCapy'

import type { Catalog, Scope } from './personal-capy-queries'
import type { StoredFile } from '../files/contract'

/** Where a saved file came from: what was kept with the person's own copy. */
export function CapyOrigin({ teamId, file }: { teamId: string; file: StoredFile }) {
  const origin = file.capy!
  const fields: [string, string | undefined][] = [
    [t('From'), origin.captainName],
    [t('Version'), origin.version],
    [t('Saved'), shortDate(file.createdAt)],
  ]

  return (
    <div data-ph-mask="" className="space-y-3">
      <dl className="space-y-3">
        {fields.map(([name, value]) =>
          value ? (
            <div key={name} className="flex justify-between gap-3">
              <dt className="text-tertiary">{name}</dt>
              <dd dir="auto" className="min-w-0 text-end font-medium [overflow-wrap:anywhere]">
                {value}
              </dd>
            </div>
          ) : null,
        )}
      </dl>
      <OpenConversation teamId={teamId} captain={origin.captainId} />
    </div>
  )
}

/** Offered only while this person's connection still reaches the Captain; nothing says why not. */
function OpenConversation({ teamId, captain }: { teamId: string; captain: string }) {
  const { scope, supported, changing } = usePersonalCapyScope(teamId, true)

  if (!scope || !supported || changing) return null

  return <Reachable key={scope.connectionVersion} scope={scope} captain={captain} />
}

function Reachable({ scope, captain }: { scope: Scope; captain: string }) {
  const catalog = useCapy<Catalog>(scope, { kind: 'capy-captains' })
  const revision = catalog.isSuccess && catalog.data.connected ? catalog.data.revision : ''
  const found = useCapy<Catalog>(
    scope,
    { kind: 'capy-captains', pinned: [captain], revision },
    Boolean(revision),
  )

  if (!revision || !found.isSuccess || !found.data.connected) return null
  if (!found.data.chosen.some((item) => item.id === captain)) return null
  const open = () => {
    const session = `${scope.teamId}:${scope.userId}:${scope.epoch}:${revision}`

    selectCaptain(session, captain, true)
    openCaptain(session, captain)
    const page = emptyNavigation({ kind: 'team', teamId: scope.teamId }, CAPY_CAPTAIN_PAGE)

    openInApp(pageLocationForNavigation(page).href)
  }

  return (
    <Button variant="secondary" size="sm" className="w-full" onClick={open}>
      {t('Open conversation')}
    </Button>
  )
}
