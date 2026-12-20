import { useQuery } from '@tanstack/react-query'
import { ArrowLeftRight, Eye, EyeOff, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { reviewTarget } from '../../design/canvas/helpers'
import { PlayMode } from '../../design/canvas/PlayMode'
import { ReviewDialog } from '../../design/canvas/ReviewDialog'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { ModalFooter } from '../../mexerica/dialog/ModalLayout'

import { genId } from './helpers'
import { StepPaths } from './StepPaths'
import { StepScreens } from './StepScreens'

import type { Diagram, DiagramEdge, DiagramView } from '../schema'
import type { StepPlayback } from './StepScreens'
import type { Dispatch, SetStateAction } from 'react'

type Props = {
  task?: (prompt: string, options?: { draftTask?: boolean }) => void
  saved: boolean
  diagram: Diagram
  view: DiagramView
  editing: boolean
  record: () => void
  setDiagram: Dispatch<SetStateAction<Diagram>>
  select: (id: string) => void
}

// Keyboard-accessible alternative to picking small handles on the canvas.
export function MapDetails({
  task,
  saved,
  diagram,
  view,
  editing,
  record,
  setDiagram,
  select,
}: Props) {
  const [open, setOpen] = useState(false)
  const [playing, play] = useState<StepPlayback | null>(null)
  const [review, setReview] = useState<ReturnType<typeof reviewTarget>>(null)
  const role = useTeamRole(diagram.teamId)
  const screens = useQuery({
    queryKey: queryKeys.visualDesigns(diagram.teamId),
    queryFn: () => api.designsList(diagram.teamId),
    enabled: open,
    staleTime: 0,
  })
  const [deleting, setDeleting] = useState(false)
  const [filter, setFilter] = useState('')
  const names = new Map(diagram.nodes.map((n) => [n.id, n.label]))
  const matches = (text: string) =>
    text.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())
  const change = (fn: (v: DiagramView) => DiagramView) => {
    record()
    setDiagram((d) => ({ ...d, views: d.views.map((v) => (v.id === view.id ? fn(v) : v)) }))
  }
  const link = (id: string, fn: (edge: DiagramEdge) => DiagramEdge | null) =>
    change((v) => ({ ...v, edges: v.edges.flatMap((e) => (e.id === id ? (fn(e) ?? []) : e)) }))
  const duplicate = () => {
    const copy = { ...view, id: genId(), name: `${view.name} · ${t('Copy')}` }

    record()
    setDiagram((d) => ({ ...d, views: [...d.views, copy] }))
    select(copy.id)
    setOpen(false)
  }
  const remove = () => {
    const other = diagram.views.find((v) => v.id !== view.id)

    if (!other) return
    record()
    setDiagram((d) => ({ ...d, views: d.views.filter((v) => v.id !== view.id) }))
    select(other.id)
    setDeleting(false)
    setOpen(false)
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        {t('Steps')} · {t('Connections')}
      </Button>
      {playing && (
        <PlayMode
          page={playing.page}
          startId={playing.startId}
          onReview={(id) => {
            setReview(reviewTarget(playing.design, playing.page, id))
            play(null)
          }}
          onClose={() => play(null)}
        />
      )}
      {review && <ReviewDialog {...review} task={task} close={() => setReview(null)} />}
      {open && !playing && !review && (
        <Modal
          open
          title={view.name}
          appearance="prompt"
          width={560}
          onClose={() => setOpen(false)}
          footer={
            <ModalFooter>
              <Button size="sm" onClick={() => setOpen(false)}>
                {t('Done')}
              </Button>
            </ModalFooter>
          }
        >
          <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto px-5 pb-4 text-sm">
            {editing && (
              <div className="flex flex-wrap gap-2">
                <input
                  aria-label={t('Rename')}
                  key={view.id + view.name}
                  defaultValue={view.name}
                  className={`${fieldClass} h-8`}
                  onBlur={(e) => {
                    const name = e.currentTarget.value.trim()

                    if (name && name !== view.name) change((v) => ({ ...v, name }))
                    else e.currentTarget.value = view.name
                  }}
                />
                <Button size="sm" variant="secondary" onClick={duplicate}>
                  {t('Duplicate')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={diagram.views.length <= 1}
                  onClick={() => setDeleting(true)}
                >
                  {t('Delete {name}', { name: view.name })}
                </Button>
              </div>
            )}
            <input
              type="search"
              aria-label={t('Search')}
              placeholder={t('Search')}
              className={`${fieldClass} h-8`}
              value={filter}
              onChange={(e) => setFilter(e.currentTarget.value)}
            />
            {screens.error && <p role="status">{t('Failed to load designs')}</p>}
            <h3 className="font-semibold">{t('Steps')}</h3>
            <ol className="list-decimal space-y-2 pl-5">
              {diagram.nodes.map((n) => {
                const hidden = Boolean(view.nodeStyles?.[n.id]?.hidden)

                if ((hidden && !editing) || !matches(`${n.label} ${n.owner ?? ''}`)) return null

                return (
                  <li key={n.id} className="border-b border-main pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="break-words">
                        {n.label}
                        {(n.owner || (!n.size && !n.url && n.kind === 'abstract')) &&
                          ` · ${n.owner || t('Unassigned')}`}
                        {hidden && ` · ${t('Hidden')}`}
                      </span>
                      {editing && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            change((v) => ({
                              ...v,
                              nodeStyles: {
                                ...v.nodeStyles,
                                [n.id]: { ...v.nodeStyles?.[n.id], hidden: !hidden },
                              },
                            }))
                          }
                        >
                          {hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                          {hidden ? t('Show') : t('Hide')} · {view.name}
                        </Button>
                      )}
                    </div>
                    {!hidden && !n.size && (
                      <>
                        <StepPaths
                          view={view}
                          nodes={diagram.nodes}
                          source={n.id}
                          add={
                            editing
                              ? (edge) => change((v) => ({ ...v, edges: [...v.edges, edge] }))
                              : undefined
                          }
                        />
                        <StepScreens
                          diagram={diagram}
                          viewId={view.id}
                          nodeId={n.id}
                          play={play}
                          editing={
                            editing && saved && (role === 'EDITOR' || role === 'ADMINISTRATOR')
                          }
                          designs={screens.error ? [] : (screens.data ?? [])}
                        />
                      </>
                    )}
                  </li>
                )
              })}
            </ol>
            <h3 className="font-semibold">{t('Connections')}</h3>
            {view.edges.map((edge) => {
              const description = [names.get(edge.source), names.get(edge.target)].join(' → ')

              if (
                view.nodeStyles?.[edge.source]?.hidden ||
                view.nodeStyles?.[edge.target]?.hidden ||
                !matches(`${description} ${edge.label ?? ''}`)
              )
                return null

              return (
                <div key={edge.id}>
                  <p>{description}</p>
                  {editing ? (
                    <div className="mt-1 flex items-center gap-2">
                      <input
                        key={edge.id + String(edge.label)}
                        aria-label={t('Link label')}
                        placeholder={t('Link label')}
                        className={`${fieldClass} h-8`}
                        defaultValue={edge.label ?? ''}
                        onBlur={(e) => {
                          const label = e.currentTarget.value.trim()

                          if (label !== (edge.label ?? ''))
                            link(edge.id, (item) => ({ ...item, label }))
                        }}
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          link(edge.id, (e) => ({ ...e, source: e.target, target: e.source }))
                        }
                      >
                        <ArrowLeftRight size={14} />
                        {t('Direction')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t('Delete {name}', { name: description })}
                        onClick={() => link(edge.id, () => null)}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  ) : (
                    edge.label && <span className="text-secondary">{edge.label}</span>
                  )}
                </div>
              )
            })}
          </div>
        </Modal>
      )}
      {deleting && (
        <ConfirmDialog
          open
          destructive
          title={t('Delete {name}?', { name: view.name })}
          description={`${t('Connections')} · ${String(view.edges.length)}`}
          onConfirm={remove}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  )
}
