// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { genId } from './helpers'

import type { DiagramEdge, DiagramNode, DiagramView } from '../schema'

function visiblePaths(view: DiagramView, nodes: DiagramNode[], source: string) {
  const names = new Map(nodes.map((node) => [node.id, node.label]))

  return view.edges
    .filter(
      (e) => e.source === source && !view.nodeStyles?.[e.target]?.hidden && names.has(e.target),
    )
    .map((e) => ({ id: e.id, label: e.label, next: names.get(e.target) }))
}

export function StepPaths({
  view,
  nodes,
  source,
  add,
}: {
  view: DiagramView
  nodes: DiagramNode[]
  source: string
  add?: (edge: DiagramEdge) => void
}) {
  const [target, setTarget] = useState('')
  const [label, setLabel] = useState('')
  const choices = nodes.filter(
    (n) => n.id !== source && !n.size && !view.nodeStyles?.[n.id]?.hidden,
  )
  const paths = visiblePaths(view, nodes, source)
  const valid =
    choices.some((n) => n.id === target) &&
    !view.edges.some(
      (e) => e.source === source && e.target === target && (e.label ?? '') === label.trim(),
    )

  return (
    <>
      {paths.length > 0 && (
        <ul className="mt-1 space-y-1 text-[13px] text-secondary">
          {paths.map((path) => (
            <li key={path.id}>
              {path.label || t('Next')} → {path.next}
            </li>
          ))}
        </ul>
      )}
      {add && choices.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-link">{t('Add a path')}</summary>
          <form
            className="mt-2 flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!valid) return
              add({ id: genId(), source, target, label: label.trim() })
              setTarget('')
              setLabel('')
            }}
          >
            <input
              aria-label={t('Link label')}
              placeholder={t('Condition, e.g. Approved')}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className={`${fieldClass} h-8 min-w-32 flex-1`}
            />
            <AppSelect
              size="sm"
              className="min-w-32 flex-1"
              ariaLabel={t('Next')}
              placeholder={t('Next')}
              value={target}
              onValueChange={setTarget}
              options={choices.map((n) => ({ value: n.id, label: n.label }))}
            />
            <Button size="sm" variant="secondary" disabled={!valid} type="submit">
              {t('Add')}
            </Button>
          </form>
        </details>
      )}
    </>
  )
}
