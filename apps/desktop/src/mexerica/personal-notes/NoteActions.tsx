// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Popover } from '@base-ui/react/popover'
import { Archive, ArchiveRestore, Palette, Pin } from 'lucide-react'
import { useRef, useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { apply, describe, fieldsOf } from './actions'
import { notesCall, notesKeys } from './client'
import { draftKey, hasDraft } from './drafts'
import { NoteColors } from './NoteStyle'

import type { Note, NoteExtras, NotesScope, NoteSummary } from './contract'

export function NoteActions({ note, scope }: { note: NoteSummary; scope: NotesScope }) {
  const [busy, setBusy] = useState(false)
  const [palette, setPalette] = useState(false)
  const pin = useRef<HTMLButtonElement>(null)

  async function change(next: NoteExtras) {
    if (busy) return
    setBusy(true)
    try {
      // A preview may be truncated. Save only from the complete revision the person saw.
      const full = (await notesCall(scope, { kind: 'read', id: note.id })) as Note

      if (!pin.current?.isConnected) return
      if (full.id !== note.id || full.rev !== note.rev || hasDraft(draftKey(scope, note.id))) {
        toast.error(t('Not saved'), t('Changed elsewhere'))
        void queryClient.invalidateQueries({ queryKey: notesKeys.all(scope) })

        return
      }
      await apply(scope, {
        kind: 'note.edit',
        id: full.id,
        baseRev: full.rev,
        fields: { ...fieldsOf(full), ...next },
      })
      void queryClient.invalidateQueries({ queryKey: notesKeys.note(scope, note.id) })
    } catch (error) {
      if (pin.current?.isConnected) toast.error(t('Not saved'), describe(error))
      void queryClient.invalidateQueries({ queryKey: notesKeys.all(scope) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <IconButton
        ref={pin}
        className="note-pin"
        label={note.pinned ? t('Unpin note') : t('Pin note')}
        icon={<Pin fill={note.pinned ? 'currentColor' : 'none'} aria-hidden />}
        aria-pressed={!!note.pinned}
        disabled={busy}
        onClick={() => void change({ pinned: !note.pinned })}
      />
      <div className="note-tools" data-open={palette || undefined}>
        <Popover.Root open={palette} onOpenChange={setPalette}>
          <Popover.Trigger
            render={
              <IconButton label={t('Note color')} icon={<Palette aria-hidden />} disabled={busy} />
            }
          />
          <Popover.Portal>
            <Popover.Positioner className="z-floating" sideOffset={5} collisionPadding={8}>
              <Popover.Popup
                aria-label={t('Note color')}
                className="personal-area-vars w-56 rounded-xl border border-main bg-surface-raised p-3 shadow-[shadow:var(--surface-shadow-raised)]"
              >
                <NoteColors
                  value={note.color ?? ''}
                  onChange={(color) => {
                    setPalette(false)
                    if (color !== note.color) void change({ color })
                  }}
                />
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
        <IconButton
          label={note.archived ? t('Unarchive note') : t('Archive note')}
          icon={note.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
          disabled={busy}
          onClick={() => void change({ archived: !note.archived })}
        />
      </div>
    </>
  )
}
