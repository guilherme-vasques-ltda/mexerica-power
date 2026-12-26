// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Archive, ArchiveRestore, Pin, PinOff } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import type { NoteColor, NoteExtras } from './contract'

import './note-colors.css'

const COLORS: { value: NoteColor; label: () => string }[] = [
  { value: '', label: () => t('No color') },
  { value: 'red', label: () => t('Red') },
  { value: 'orange', label: () => t('Orange') },
  { value: 'yellow', label: () => t('Yellow') },
  { value: 'green', label: () => t('Green') },
  { value: 'teal', label: () => t('Teal') },
  { value: 'blue', label: () => t('Blue') },
  { value: 'purple', label: () => t('Purple') },
  { value: 'pink', label: () => t('Pink') },
  { value: 'brown', label: () => t('Brown') },
  { value: 'gray', label: () => t('Gray') },
]

export function NoteColors({
  value,
  disabled,
  onChange,
}: {
  value: NoteColor
  disabled?: boolean
  onChange: (color: NoteColor) => void
}) {
  return (
    <div className="personal-area-swatches" role="radiogroup" aria-label={t('Note color')}>
      {COLORS.map((color) => (
        <button
          key={color.value || 'none'}
          type="button"
          role="radio"
          data-color={color.value}
          aria-checked={value === color.value}
          aria-label={color.label()}
          title={color.label()}
          disabled={disabled}
          onClick={() => onChange(color.value)}
        />
      ))}
    </div>
  )
}

/** Color, pin and archive of one note, shown only when the server keeps them. */
export function NoteStyle({
  value,
  disabled,
  archive = true,
  onChange,
}: {
  value: Required<NoteExtras>
  disabled?: boolean
  archive?: boolean
  onChange: (next: NoteExtras) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <NoteColors
        value={value.color}
        disabled={disabled}
        onChange={(color) => onChange({ color })}
      />
      <span className="flex-1" />
      <IconButton
        label={value.pinned ? t('Unpin note') : t('Pin note')}
        icon={value.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
        aria-pressed={value.pinned}
        disabled={disabled}
        onClick={() => onChange({ pinned: !value.pinned })}
      />
      {archive && (
        <IconButton
          label={value.archived ? t('Unarchive note') : t('Archive note')}
          icon={value.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
          aria-pressed={value.archived}
          disabled={disabled}
          onClick={() => onChange({ archived: !value.archived })}
        />
      )}
    </div>
  )
}
