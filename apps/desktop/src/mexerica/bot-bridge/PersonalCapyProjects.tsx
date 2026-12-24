import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { call, root, useCapy } from './personal-capy-queries'
import { QueryState } from './PersonalCapyStates'
import { useCapyTree } from './useCapyTree'

import type { CapyLinkSource } from '../../../shared/mexerica/personal-capy-contract'
import type { CapySources, Scope } from './personal-capy-queries'

type Link = { source: CapyLinkSource; sourceId: string }

/** Where each linked Capy project or Captain shows in the person's Tasks (MEP-1940). */
export function CapyProjectLinks({ scope }: { scope: Scope }) {
  const tree = useCapyTree(scope.teamId)

  if (!tree.enabled) return null

  return (
    <section className="space-y-2 pt-2">
      <h3 className="font-medium text-main">{t('Show in your projects')}</h3>
      <p className="text-secondary">
        {t('Choose where Capy projects and Captains appear in Tasks. Only you see this.')}
      </p>
      {tree.revision ? (
        <Links scope={scope} revision={tree.revision} links={tree.links} projects={tree.projects} />
      ) : (
        <QueryState query={tree.query} />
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
  const sources = useCapy<CapySources>(scope, { kind: 'capy-sources', revision })
  const [chosen, setChosen] = useState('')
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  if (!sources.isSuccess) return <QueryState query={sources} />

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
  const save = async ({ source, sourceId }: Link, mexericaProject: string | null) => {
    setBusy(true)
    setFailed(false)
    try {
      const op = { kind: 'capy-link', revision, source, sourceId, mexericaProject } as const

      await call(scope, op)
      await queryClient.invalidateQueries({ queryKey: [...root(scope), { kind: 'capy-tree' }] })
      setChosen('')
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      {links.length > 0 && (
        <ul className="space-y-2">
          {links.map((link) => {
            const name = names.get(keyOf(link)) ?? t('Unavailable')

            return (
              <li key={keyOf(link)} className="flex items-center gap-2">
                <bdi className="min-w-0 flex-1 truncate text-main" title={name}>
                  {name}
                </bdi>
                <AppSelect
                  size="sm"
                  className="w-44 shrink-0"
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
                  className="shrink-0"
                  disabled={busy}
                  onClick={() => void save(link, null)}
                >
                  {t('Unlink')}
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <AppSelect
          size="sm"
          className="min-w-0 flex-1"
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
          className="w-44 shrink-0"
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
          className="shrink-0"
          disabled={busy || !pick || !projectOptions.some((item) => item.value === target)}
          onClick={() => pick && void save(pick, target)}
        >
          {t('Add')}
        </Button>
      </div>
      {failed && <p role="status">{t('Could not save. Try again.')}</p>}
    </div>
  )
}
