import { Pencil, Trash2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { reviewTime } from './frames'
import { FramePreview } from './ReviewImage'

import type { Note } from './reviewNotes'

export function ReviewNote({
  note,
  seek,
  edit,
  remove,
  disabled,
  showSource,
}: {
  note: Note
  seek: () => void
  edit: () => void
  remove: () => void
  disabled: boolean
  showSource: boolean
}) {
  const time = reviewTime(note.time)

  return (
    <li className="flex items-start gap-1 rounded-md bg-surface-panel p-1">
      <Button
        size="xs"
        variant="ghost"
        className="font-medium tabular-nums text-link"
        dir="ltr"
        onClick={seek}
        disabled={disabled}
      >
        {time}
      </Button>
      {note.image && (
        <FramePreview image={note.image} className="h-8 w-10 shrink-0 rounded object-cover" />
      )}
      <div className="min-w-0 flex-1 break-words pt-1 text-xs" dir="auto">
        {showSource && <p className="text-secondary">{note.source.label}</p>}
        <p className="whitespace-pre-wrap">{note.text}</p>
      </div>
      <IconButton
        size="sm"
        icon={<Pencil aria-hidden />}
        label={`${t('Edit')} ${time}`}
        onClick={edit}
        disabled={disabled}
      />
      <IconButton
        size="sm"
        icon={<Trash2 aria-hidden />}
        label={`${t('Remove')} ${time}`}
        onClick={remove}
        disabled={disabled}
      />
    </li>
  )
}
