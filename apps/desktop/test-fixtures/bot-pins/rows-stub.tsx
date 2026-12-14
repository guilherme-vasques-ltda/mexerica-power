import { createElement } from 'react'

import { SESSION_DRAG_TYPE } from '../../src/app/workspace/splitLayout'

import type { Item } from '../../src/components/sidebar/types'

/** Stands in for the real row list: a draggable row per Bot that carries its session id, as a row does. */
export function SidebarSectionList({ sections }: { sections: { items: Item[] }[] }) {
  return createElement(
    'ul',
    null,
    sections.flatMap((section) =>
      section.items.map((item) =>
        createElement(
          'li',
          {
            key: item.key,
            draggable: true,
            'data-row': item.key,
            className: 'h-8 px-2 text-[13px] leading-8',
            onDragStart: (event: React.DragEvent) => {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData(
                SESSION_DRAG_TYPE,
                JSON.stringify({ sessionId: item.key.replace('agent-session:', ''), teamId: 't1' }),
              )
            },
          },
          item.label,
        ),
      ),
    ),
  )
}
