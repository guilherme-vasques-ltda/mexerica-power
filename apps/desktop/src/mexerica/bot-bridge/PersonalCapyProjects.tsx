import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { call, root, useCapy } from './personal-capy-queries'
import { QueryState } from './PersonalCapyStates'
import { useCapyTree } from './useCapyTree'

import type { CapyLinkSource } from '../../../shared/mexerica/personal-capy-contract'
import type { CapySources, Scope } from './personal-capy-queries'

type Link = { source: CapyLinkSource; sourceId: string }

// One set of columns for every row, so the destination selects line up in any language.
const ROW = 'col-span-full grid grid-cols-subgrid items-center'

/** Where each linked Capy project or Captain shows in the person's Tasks (MEP-1940). */
export function CapyProjectLinks({ scope }: { scope: Scope }) {
  const tree = useCapyTree(scope.teamId)

  if (!tree.enabled) return null

  return (
    <section className="space-y-2 pt-2">
      <h3 className="text-[14px] font-medium text-main">{t('Show in your projects')}</h3>
      <p className="text-secondary">
        {t('Choose where Capy projects and Captains appear in Jobs. Only you see this.')}
      </p>
      {tree.revision ? (
        <Links scope={scope} revision={tree.revision} links={tree.links} projects={tree.projects} />
      ) : (
        <QueryState query={tree.query} scope={scope} op={{ kind: 'capy-tree' }} />
      )}
    </section>
  )
}

function Links({
  scope,
  revision,
  links,
  projects,
}: {
  scope: Scope
  revision: string
  links: ReturnType<typeof useCapyTree>['links']
  projects: ReturnType<typeof useCapyTree>['projects']
}) {
  const op = { kind: 'capy-sources', revision } as const
  const sources = useCapy<CapySources>(scope, op)
  const [chosen, setChosen] = useState('')
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const rows = useRef<HTMLDivElement>(null)
  // The pressed button is disabled while saving and an unlinked row goes away, so focus moves to
  // the row that took its place once the list has caught up.
  const refocus = useRef<{ row: number; count: number }>(null)

  useEffect(() => {
    const next = refocus.current

    if (!next || busy || links.length !== next.count) return
    refocus.current = null
    const found = rows.current?.querySelectorAll('[data-row]')

    found?.[Math.min(next.row, found.length - 1)]?.querySelector('button')?.focus()
  })

  if (!sources.isSuccess) return <QueryState query={sources} scope={scope} op={op} />

  const options = [
    ...sources.data.projects.map(({ id, name }) => ({
      source: 'project' as const,
      sourceId: id,
      label: t('Capy project: {name}', { name }),
    })),
    ...sources.data.captains.map(({ id, name }) => ({
      source: 'captain' as const,
      sourceId: id,
      label: t('Captain: {name}', { name: name || 'Capy' }),
    })),
  ]
  const keyOf = (item: Link) => `${item.source}:${item.sourceId}`
  const names = new Map(options.map((item) => [keyOf(item), item.label]))
  const linked = new Set(links.map(keyOf))
  const unlinked = options.filter((item) => !linked.has(keyOf(item)))
  const pick = unlinked.find((item) => keyOf(item) === chosen)
  const projectOptions = projects.map(({ id, name }) => ({ value: id, label: name }))
  const save = async (
    { source, sourceId }: Link,
    mexericaProject: string | null,
    then?: { row: number; count: number },
  ) => {
    setBusy(true)
    try {
      const change = { kind: 'capy-link', revision, source, sourceId, mexericaProject } as const

      await call(scope, change)
      await queryClient.invalidateQueries({ queryKey: [...root(scope), { kind: 'capy-tree' }] })
      setChosen('')
      refocus.current = then ?? null
    } catch (error) {
      refocus.current = then ? { ...then, count: links.length } : null
      toast.apiError(t('Could not save'), error, {
        safeDescription: () => t('Check your connection and try again.'),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div ref={rows} className="grid grid-cols-[minmax(0,1fr)_10rem_max-content] gap-2">
      {links.length > 0 && (
        <ul className={`${ROW} gap-y-2`}>
          {links.map((link, index) => {
            const name = names.get(keyOf(link)) ?? t('Unavailable')

            return (
              <li key={keyOf(link)} data-row className={ROW}>
                <span className="min-w-0 truncate text-main" title={name}>
                  {name}
                </span>
                <AppSelect
                  size="sm"
                  className="min-w-0"
                  triggerClassName="w-full"
                  ariaLabel={`${t('Choose a project')}: ${name}`}
                  value={link.mexericaProject}
                  options={projectOptions}
                  disabled={busy}
                  onValueChange={(value) => void save(link, value)}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  className="justify-self-start"
                  disabled={busy}
                  onClick={() => void save(link, null, { row: index, count: links.length - 1 })}
                >
                  {t('Unlink')}
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {unlinked.length > 0 && (
        <div data-row className={ROW}>
          <AppSelect
            size="sm"
            className="min-w-0"
            triggerClassName="w-full"
            ariaLabel={t('Capy project or Captain')}
            placeholder={t('Capy project or Captain')}
            value={chosen}
            options={unlinked.map((item) => ({ value: keyOf(item), label: item.label }))}
            disabled={busy}
            onValueChange={setChosen}
          />
          <AppSelect
            size="sm"
            className="min-w-0"
            triggerClassName="w-full"
            ariaLabel={t('Choose a project')}
            placeholder={t('Choose a project')}
            value={target}
            options={projectOptions}
            disabled={busy}
            onValueChange={setTarget}
          />
          <Button
            size="sm"
            variant="secondary"
            className="justify-self-start"
            disabled={busy || !pick || !projectOptions.some((item) => item.value === target)}
            onClick={() =>
              pick && void save(pick, target, { row: Infinity, count: links.length + 1 })
            }
          >
            {t('Add')}
          </Button>
        </div>
      )}
    </div>
  )
}
