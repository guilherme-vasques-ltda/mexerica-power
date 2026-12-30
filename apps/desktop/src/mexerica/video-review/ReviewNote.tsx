import { Pencil, Trash2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { reviewTime } from './frames'
import { useFrameUrl } from './ReviewImage'

export type Note = { id: number; time: number; text: string; image?: Blob }

export function ReviewNote({
  note,
  seek,
  edit,
  remove,
  disabled,
}: {
  note: Note
  seek: () => void
  edit: () => void
  remove: () => void
  disabled: boolean
}) {
  const time = reviewTime(note.time)
  const url = useFrameUrl(note.image)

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
      {url && (
        <img src={url} alt={t('Screenshot')} className="h-8 w-10 shrink-0 rounded object-cover" />
      )}
      <p dir="auto" className="min-w-0 flex-1 whitespace-pre-wrap break-words pt-1 text-xs">
        {note.text}
      </p>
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
