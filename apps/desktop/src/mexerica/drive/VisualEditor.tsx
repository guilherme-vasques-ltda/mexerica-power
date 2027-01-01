import { ListChecks, List, Table2, Type } from 'lucide-react'
import { memo, useImperativeHandle, useMemo } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { useVisualDocument } from './useVisualDocument'
import { linkDefinitions } from './visualDocument'
import { VisualList } from './VisualList'
import { VisualTable } from './VisualTable'
import { VisualSource, VisualText } from './VisualText'

import type { VisualActions } from './useVisualDocument'
import type { Block, Insert } from './visualDocument'
import type { FocusEvent, Ref } from 'react'

export type VisualHandle = { insert: (kind: Insert) => void }

const inserts = () =>
  [
    {
      kind: 'tasks',
      label: t('Checklist|document'),
      start: t('Add a checklist'),
      icon: <ListChecks />,
    },
    { kind: 'bullets', label: t('Bullet list'), start: t('Add a list'), icon: <List /> },
    { kind: 'table', label: t('Table'), start: t('Add a table'), icon: <Table2 /> },
    { kind: 'text', label: t('Text'), start: t('Add text'), icon: <Type /> },
  ] as const

export function VisualInserts({
  locked,
  onInsert,
}: {
  locked: boolean
  onInsert: (kind: Insert) => void
}) {
  return inserts().map(({ kind, label, icon }) => (
    <IconButton
      key={kind}
      size="sm"
      label={label}
      disabled={locked}
      icon={icon}
      onClick={() => onInsert(kind)}
    />
  ))
}

type BlockProps = {
  block: Block
  position: number
  editing: boolean
  source: string
  locked: boolean
  teamId: string
  actions: VisualActions
}

function Fields({ block, position, editing, source, locked, teamId, actions }: BlockProps) {
  const shared = { locked, actions }

  if (editing) return <VisualSource block={block} position={position} {...shared} />
  if (block.kind === 'list') return <VisualList block={block} {...shared} />
  if (block.kind === 'table') return <VisualTable block={block} {...shared} />
  if (!block.text) return null

  return (
    <VisualText block={block} position={position} source={source} teamId={teamId} {...shared} />
  )
}

const VisualBlock = memo(function VisualBlock(props: BlockProps) {
  const { block, actions } = props

  function blur(event: FocusEvent<HTMLDivElement>) {
    const { currentTarget, relatedTarget, target } = event

    if (relatedTarget && currentTarget.contains(relatedTarget)) return
    // The window lost focus: the field still has it.
    if (!relatedTarget && document.activeElement === target) return
    actions.leave(block.id)
  }

  return (
    <div
      data-block={block.id}
      className="min-w-0 space-y-1 [contain-intrinsic-size:auto_3rem] [content-visibility:auto]"
      onFocus={() => actions.focus(block.id)}
      onBlur={blur}
    >
      <Fields {...props} />
    </div>
  )
})

/** The document block by block. Only the block being edited is written again. */
export function VisualEditor({
  ref,
  content,
  locked,
  teamId,
  onEdit,
}: {
  ref: Ref<VisualHandle>
  content: string
  locked: boolean
  teamId: string
  onEdit: (content: string) => void
}) {
  const { state, editing, root, scope, actions } = useVisualDocument({ content, locked, onEdit })
  const definitions = useMemo(() => linkDefinitions(state.blocks), [state.blocks])

  useImperativeHandle(ref, () => ({ insert: actions.insert }), [actions])
  const empty = editing === null && state.blocks.every((block) => !block.text)

  return (
    <div ref={root} data-visual={scope} className="min-w-0 space-y-3">
      {state.blocks.map((block, index) => (
        <VisualBlock
          key={block.id}
          block={block}
          position={index + 1}
          editing={editing === block.id}
          source={
            block.kind === 'other' && !block.code && definitions
              ? `${block.text}\n\n${definitions}`
              : block.text
          }
          locked={locked}
          teamId={teamId}
          actions={actions}
        />
      ))}
      {empty && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-secondary">{t('This document is empty. Start with:')}</p>
          <div className="flex flex-wrap gap-2">
            {inserts().map(({ kind, start, icon }) => (
              <Button
                key={kind}
                size="sm"
                variant="secondary"
                data-start
                disabled={locked}
                onClick={() => actions.insert(kind)}
              >
                <span className="[&_svg]:size-3.5">{icon}</span>
                {start}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
