import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { useSharedTaskScope } from '../shared-tasks/useSharedTasks'

import { CapyCrew, CapyHistory } from './PersonalCapyDetails'
import { PageActions, QueryState, call, root, useCapy } from './personal-capy-queries'
import { useExternalCapabilities } from './useExternalBots'

import type { Catalog, Scope } from './personal-capy-queries'

export function PersonalCapy({ teamId, page }: { teamId: string; page: 'bots' | 'tasks' }) {
  const scope = useSharedTaskScope(teamId)
  const supported = useExternalCapabilities(teamId).personalCapy === 1

  if (!scope || !supported) return null
  return (
    <CapySidebar key={`${scope.teamId}:${scope.userId}:${scope.epoch}`} scope={scope} page={page} />
  )
}

function CapySidebar({ scope, page }: { scope: Scope; page: 'bots' | 'tasks' }) {
  const catalog = useCapy<Catalog>(scope, { kind: 'capy-captains' })
  const [manage, setManage] = useState(false)
  const [opened, setOpened] = useState<{ id: string; revision: string }>()
  const data = catalog.isSuccess && catalog.data?.connected ? catalog.data : null
  const active =
    data?.revision === opened?.revision
      ? data?.chosen.find((captain) => captain.id === opened?.id)
      : undefined

  if (page === 'tasks') {
    if (catalog.isError)
      return (
        <div className="px-2 py-2">
          <QueryState query={catalog} />
        </div>
      )
    if (!data?.chosen.length) return null
    return (
      <section className="space-y-2 px-2 py-2">
        <h3 className="text-[12px] font-medium text-secondary">{t('Capy Captains')}</h3>
        {data.chosen.map((captain) => (
          <CapyCrew
            key={`${data.revision}:${captain.id}`}
            scope={scope}
            captain={captain}
            revision={data.revision}
          />
        ))}
      </section>
    )
  }

  return (
    <section className="shrink-0 space-y-1 px-2 py-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[12px] font-medium text-secondary">{t('Capy Captains')}</h3>
        <Button size="xs" variant="ghost" onClick={() => setManage(true)}>
          {t('Manage')}
        </Button>
      </div>
      {data?.chosen.map((captain) => (
        <Button
          key={captain.id}
          size="sm"
          variant="ghost"
          className="w-full justify-start"
          aria-label={captain.name || 'Capy'}
          onClick={() => setOpened({ id: captain.id, revision: data.revision })}
        >
          <span dir="auto" className="truncate">
            {captain.name || 'Capy'}
          </span>
          <span aria-hidden className="ms-auto text-[11px] text-tertiary">
            Capy
          </span>
        </Button>
      ))}
      {opened && (
        <Modal open title={active?.name || 'Capy'} width={640} onClose={() => setOpened(undefined)}>
          {active && data ? (
            <CapyHistory
              key={`${data.revision}:${active.id}`}
              captain={active}
              revision={data.revision}
              scope={scope}
            />
          ) : (
            <p className="px-5 pb-5 text-[13px] text-secondary" role="status">
              {t('No access')}
            </p>
          )}
        </Modal>
      )}
      {manage && (
        <Modal open title={t('Capy Captains')} width={540} onClose={() => setManage(false)}>
          <div className="space-y-3 px-5 pb-5 text-[13px]">
            {!catalog.isSuccess ? (
              <QueryState query={catalog} />
            ) : data ? (
              <CaptainPicker key={data.revision} scope={scope} data={data} />
            ) : (
              <p className="text-secondary">{t('Connect Capy from the New menu.')}</p>
            )}
          </div>
        </Modal>
      )}
    </section>
  )
}

function CaptainPicker({
  scope,
  data,
}: {
  scope: Scope
  data: Extract<Catalog, { connected: true }>
}) {
  const [cursor, setCursor] = useState<string>()
  const page = useCapy<Catalog>(cursor ? scope : null, {
    kind: 'capy-captains',
    revision: data.revision,
    cursor,
  })
  const selection = useMutation(
    {
      mutationFn: ({ captain, selected }: { captain: string; selected: boolean }) =>
        call(scope, { kind: 'capy-select', revision: data.revision, captain, selected }),
      onSettled: () => queryClient.invalidateQueries({ queryKey: root(scope) }),
      onError: (error) => toast.apiError(t('Could not save'), error),
    },
    queryClient,
  )
  const current = cursor ? (page.isSuccess && page.data?.connected ? page.data : null) : data
  if (!current) return <QueryState query={page} />
  return (
    <>
      <p className="text-secondary">{t('Choose up to 10 Captains for the sidebar.')}</p>
      {current.items.length === 0 && (
        <p className="text-secondary">
          {t('No Captains in this Capy account yet. Create one in Capy, then come back.')}
        </p>
      )}
      <div className="divide-y divide-line-control">
        {current.items.map((captain) => {
          const selected = data.chosen.some((item) => item.id === captain.id)
          return (
            <div key={captain.id} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0">
                <span dir="auto" className="block wrap-anywhere font-medium text-main">
                  {captain.name || 'Capy'}
                </span>
                {captain.description && (
                  <span dir="auto" className="block wrap-anywhere text-secondary">
                    {captain.description}
                  </span>
                )}
              </span>
              <Switch
                checked={selected}
                disabled={selection.isPending || (!selected && data.chosen.length >= 10)}
                label={captain.name || 'Capy'}
                onChange={(checked) => selection.mutate({ captain: captain.id, selected: checked })}
              />
            </div>
          )
        })}
      </div>
      <PageActions active={cursor} next={current.cursor} move={setCursor} />
    </>
  )
}
