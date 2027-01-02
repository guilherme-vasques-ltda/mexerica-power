import { useBoard } from '../context'

import { emojiOf } from './text'

import type { Comment } from '../../../../shared/mexerica/project-issues/model'

export function Reactions({
  comment,
  onToggle,
}: {
  comment: Comment
  onToggle: (emoji: string) => void
}) {
  const { meta, canWrite } = useBoard()
  const grouped = new Map<string, { names: string[]; mine: boolean }>()

  for (const each of comment.reactions) {
    const emoji = emojiOf(each.emoji)
    const group = grouped.get(emoji) ?? { names: [], mine: false }

    if (each.user) group.names.push(each.user.name)
    group.mine ||= each.user?.id === meta?.viewer.id
    grouped.set(emoji, group)
  }
  if (!grouped.size) return null

  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {[...grouped].map(([emoji, { names, mine }]) => (
        <button
          key={emoji}
          type="button"
          disabled={!canWrite}
          aria-pressed={mine}
          aria-label={`${emoji} ${names.join(', ')}`}
          title={names.join(', ')}
          onClick={() => onToggle(emoji)}
          className="min-h-7 cursor-pointer rounded-full border border-line-control px-2.5 text-[12.5px] text-main outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus aria-pressed:border-line-focus aria-pressed:bg-state-selected"
        >
          {emoji} {names.length}
        </button>
      ))}
    </div>
  )
}
