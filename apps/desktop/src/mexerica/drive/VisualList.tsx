import { Plus } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { VisualListItem } from './VisualListItem'
import { columns, followingItem, safeItem } from './visualListSource'

import type { VisualActions } from './useVisualDocument'
import type { Block } from './visualDocument'
import type { Item } from './visualListSource'

/** How deep each item is, from the indentation of the ones above it. */
function levels(items: Item[]) {
  const open: number[] = []

  return items.map((item) => {
    const width = columns(item.indent)

    while (open.length && (open.at(-1) ?? 0) >= width) open.pop()

    return open.push(width)
  })
}

export function VisualList({
  block,
  locked,
  actions,
}: {
  block: Extract<Block, { kind: 'list' }>
  locked: boolean
  actions: VisualActions
}) {
  const depth = levels(block.items)

  function add() {
    const focus = { id: block.id, field: `i${String(block.items.length)}` }

    actions.change(
      block.id,
      (current) => {
        const last = current.kind === 'list' && current.items.at(-1)

        return last ? { items: [...current.items, followingItem(last, actions.eol())] } : null
      },
      focus,
    )
  }

  return (
    <>
      <ul className="space-y-0.5">
        {block.items.map((item, index) => (
          <VisualListItem
            // Items have no identity of their own in Markdown.
            key={index}
            id={block.id}
            item={item}
            index={index}
            level={depth[index] ?? 1}
            safe={safeItem(item)}
            locked={locked}
            actions={actions}
          />
        ))}
      </ul>
      <Button size="xs" variant="ghost" disabled={locked} onClick={add}>
        <Plus className="size-3.5" />
        {t('Add item')}
      </Button>
    </>
  )
}
