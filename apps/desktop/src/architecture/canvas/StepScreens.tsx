// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { reviewRequest, sameStep } from '../../design/review'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import type { Design, DesignPage, DesignSummary } from '../../design/schema'
import type { Diagram } from '../schema'

export type StepPlayback = { design: Design; page: DesignPage; startId: string }

type Props = {
  diagram: Diagram
  viewId: string
  nodeId: string
  editing: boolean
  designs: DesignSummary[]
  play: (screen: StepPlayback) => void
}

export function StepScreens(p: Props) {
  const { diagram, viewId, nodeId, editing, designs, play } = p
  const { teamId } = diagram
  const [choosing, setChoosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const links = designs.flatMap((d) =>
    (d.linkedScreens ?? [])
      .filter(
        ({ step }) => step.mapId === diagram.id && step.viewId === viewId && step.nodeId === nodeId,
      )
      .map((link) => ({ ...link, id: d.id, name: d.name })),
  )

  async function testScreen(id: string, pageId: string, frameId: string) {
    setBusy(true)
    try {
      const latest = await api.designsGet(teamId, id)
      const page = latest.pages.find((pg) => pg.id === pageId)
      const step = latest.reviews?.find((r) => r.pageId === pageId && r.frameId === frameId)?.step

      if (
        !page?.objects.some((o) => o.id === frameId && o.type === 'frame') ||
        step?.mapId !== diagram.id ||
        step.nodeId !== nodeId ||
        step.viewId !== viewId
      ) {
        toast.error(t('Failed to open design'))

        return
      }
      play({ design: latest, page, startId: frameId })
    } catch (error) {
      toast.apiError(t('Failed to open design'), error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {links.map(({ id, pageId, frameId, step, title, name }) => (
        <div
          key={JSON.stringify([id, pageId, frameId])}
          className="mt-1 flex flex-wrap items-center gap-2"
        >
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void testScreen(id, pageId, frameId)}
          >
            {t('Test')} · {name} / {title}
          </Button>
          {!sameStep(diagram, step) && (
            <span className="font-medium text-warning">
              {t('Step changed. Review this screen.')}
            </span>
          )}
        </div>
      ))}
      {editing && designs.length > 0 && (
        <div className="mt-1">
          {choosing ? (
            <ChooseScreen {...p} close={() => setChoosing(false)} />
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setChoosing(true)}>
              {t('Link a screen')}
            </Button>
          )}
        </div>
      )}
    </>
  )
}

function ChooseScreen({ designs, diagram, viewId, nodeId, close }: Props & { close: () => void }) {
  const { teamId } = diagram
  const [id, setId] = useState('')
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  const {
    data: design,
    isFetching,
    error,
  } = useQuery({
    queryKey: queryKeys.visualDesign(teamId, id),
    queryFn: () => api.designsGet(teamId, id),
    enabled: Boolean(id),
    staleTime: 0,
  })
  const frames =
    design?.pages.flatMap((page) =>
      page.objects.flatMap((o) =>
        o.type === 'frame'
          ? [
              {
                value: JSON.stringify([page.id, o.id]),
                label: `${page.name} · ${o.title}`,
                pageId: page.id,
                frameId: o.id,
              },
            ]
          : [],
      ),
    ) ?? []
  const selected = frames.find((f) => f.value === target)
  const existing = design?.reviews?.find(
    (r) => r.pageId === selected?.pageId && r.frameId === selected?.frameId,
  )?.step

  async function link() {
    if (!design || !selected || busy) return
    setBusy(true)
    try {
      const saved = await api.designsReview(
        teamId,
        id,
        reviewRequest(design, selected.pageId, selected.frameId, {
          kind: 'link',
          mapId: diagram.id,
          viewId,
          nodeId,
          mapVersion: diagram.updatedAt,
        }),
      )

      client.setQueryData(queryKeys.visualDesign(teamId, id), saved)
      void client.invalidateQueries({ queryKey: queryKeys.visualDesigns(teamId) })
      close()
    } catch (err) {
      void client.invalidateQueries({ queryKey: queryKeys.visualDesign(teamId, id) })
      toast.apiError(t('Failed to save design'), err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2 rounded-lg bg-surface-sunken p-2">
      <AppSelect
        size="sm"
        ariaLabel={t('Designs')}
        value={id}
        disabled={busy}
        onValueChange={(value) => {
          setId(value)
          setTarget('')
        }}
        options={designs.map((d) => ({ label: d.name, value: d.id }))}
      />
      {id && (
        <AppSelect
          size="sm"
          ariaLabel={t('Screen')}
          value={target}
          onValueChange={setTarget}
          disabled={busy || isFetching || Boolean(error)}
          options={frames}
        />
      )}
      {error && <span>{t('Failed to load designs')}</span>}
      {existing && (
        <p className="text-xs">
          {t('This replaces the link to {step}.', { step: existing.label })}
        </p>
      )}
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={close} disabled={busy}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          onClick={() => void link()}
          disabled={!selected || !design?.reviews || busy || isFetching || Boolean(error)}
        >
          {t('Link a screen')}
        </Button>
      </div>
    </div>
  )
}
