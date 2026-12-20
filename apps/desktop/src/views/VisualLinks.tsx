// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'

import { api } from '../api'
import { Modal } from '../components/Modal'
import { ReviewPreview } from '../design/canvas/ScreenContent'
import { approvalById } from '../design/review'
import { locale, t } from '../i18n'
import { queryKeys } from '../lib/query/keys'
import { teamRosterQuery } from '../lib/query/team'

import type { Diagram } from '../architecture/schema'
import type { Design } from '../design/schema'

export function ApprovalDialog({
  design,
  approval,
  close,
}: {
  design: Design
  approval: string
  close: () => void
}) {
  const { teamId, id } = design
  const fresh = useQuery({
    queryKey: queryKeys.visualDesign(teamId, id),
    queryFn: () => api.designsGet(teamId, id),
    staleTime: 0,
  })
  const members = useQuery(teamRosterQuery(teamId))
  const item = approvalById(fresh.data ?? design, approval)
  const author = members.data?.find((m) => m.id === item?.author)?.name ?? t('Team member')

  return (
    <Modal open title={t('Approved version')} description={design.name} onClose={close} width={560}>
      {fresh.error ? (
        t('Failed to open design')
      ) : item ? (
        <div className="space-y-3 px-1 text-[13px] text-main">
          <ReviewPreview
            destinations={item.destinations}
            frame={item.frame}
            paths={item.paths}
            label={t('Approved version')}
          />
          <p>
            {author} · {new Date(item.at).toLocaleString(locale)}
          </p>
          {item.step && (
            <p>
              {t('Step')} · {item.step.label} · {item.step.owner || t('Unassigned')}
            </p>
          )}
          {item.step?.paths.map(([label, target, name], i) => (
            <p key={i}>
              {label || t('Next')} → {name || target}
            </p>
          ))}
        </div>
      ) : fresh.isFetching ? (
        t('Loading…')
      ) : (
        t('Unavailable')
      )}
    </Modal>
  )
}

export function LinkedStepDialog({
  map,
  focus,
  close,
}: {
  close: () => void
  map: Diagram
  focus: { view: string; step: string }
}) {
  const fresh = useQuery({
    queryKey: queryKeys.visualMap(map.teamId, map.id),
    queryFn: () => api.archGetDiagram(map.teamId, map.id),
    staleTime: 0,
  })
  const diagram = fresh.data ?? map
  const view = diagram.views.find((v) => v.id === focus.view)
  const node = diagram.nodes.find((n) => n.id === focus.step)

  return (
    <Modal open title={t('Step')} description={diagram.name} onClose={close} width={480}>
      {fresh.error ? (
        t('Failed to open diagram')
      ) : fresh.isFetching ? (
        t('Loading…')
      ) : view && node && !node.size && !view.nodeStyles?.[node.id]?.hidden ? (
        <div className="space-y-2 px-1 text-[13px] text-main">
          <strong>
            {view.name} / {node.label} · {node.owner || t('Unassigned')}
          </strong>
          {view.edges
            .filter((e) => e.source === node.id && !view.nodeStyles?.[e.target]?.hidden)
            .map((e) => (
              <p key={e.id}>
                {e.label || t('Next')} → {diagram.nodes.find((n) => n.id === e.target)?.label}
              </p>
            ))}
        </div>
      ) : (
        t('Unavailable')
      )}
    </Modal>
  )
}
