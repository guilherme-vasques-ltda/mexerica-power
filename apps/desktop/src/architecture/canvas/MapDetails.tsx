import { ArrowLeftRight, Eye, EyeOff, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { genId } from './helpers'

import type { Diagram, DiagramEdge, DiagramView } from '../schema'
import type { Dispatch, SetStateAction } from 'react'

type Props = {
  diagram: Diagram
  view: DiagramView
  editing: boolean
  record: () => void
  setDiagram: Dispatch<SetStateAction<Diagram>>
  select: (id: string) => void
}

// Keyboard-accessible alternative to picking small handles on the canvas.
export function MapDetails({ diagram, view, editing, record, setDiagram, select }: Props) {
  const [open, setOpen] = useState(false)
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
      {open && (
        <Modal
          open
          title={view.name}
          appearance="prompt"
          width={560}
          onClose={() => setOpen(false)}
          footer={
            <Button size="sm" onClick={() => setOpen(false)}>
              {t('Done')}
            </Button>
          }
        >
          <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto p-1 text-sm">
            {editing && (
              <div className="flex flex-wrap gap-2">
                <input
                  aria-label={t('Rename')}
                  key={view.id + view.name}
                  defaultValue={view.name}
                  className={fieldClass}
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
              className={fieldClass}
              value={filter}
              onChange={(e) => setFilter(e.currentTarget.value)}
            />
            <h3 className="font-semibold">{t('Steps')}</h3>
            <ol className="list-decimal space-y-2 pl-5">
              {diagram.nodes.map((n) => {
                const hidden = Boolean(view.nodeStyles?.[n.id]?.hidden)

                if ((hidden && !editing) || !matches(`${n.label} ${n.owner ?? ''}`)) return null

                return (
                  <li key={n.id}>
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
                        className={fieldClass}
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
