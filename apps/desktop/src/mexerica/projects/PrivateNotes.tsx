// "Só eu" notes of a project (MEP-501): encrypted on this person's own devices with a key from
// their Vault. The server keeps only ciphertext, and the agent never gets them from the server.
import { useMutation, useQuery } from '@tanstack/react-query'
import { Lock, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { confirmPrivateKey, dropPrivateNote, trustPrivateDevice } from './client'
import { PrivateStartOver } from './PrivateStartOver'
import { privateDevicesQuery, privateNotesQuery, projectKeys } from './queries'

import type { PrivateDevice, PrivateKeyState, PrivateNote } from './private-contract'

const KEY_NOTICE: Partial<Record<PrivateKeyState, () => string>> = {
  noDevice: () =>
    t('Add this computer to your vault in Settings to read and write your private notes.'),
  changed: () =>
    t(
      'Your private notes keyring lost a key this computer already saw, so it was not made by your devices. Nothing is sealed with it.',
    ),
  notShared: () =>
    t(
      'Your private notes key is on another of your devices. Open this project there and let this computer read them.',
    ),
}

export function PrivateNotes({
  teamId,
  projectId,
  busy,
  onEdit,
}: {
  teamId: string
  projectId: string
  busy: boolean
  onEdit: (note: PrivateNote & { text: string }) => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const notes = useQuery(privateNotesQuery(teamId, userId, projectId), queryClient)
  const drop = useMutation(
    {
      mutationFn: (note: PrivateNote) => dropPrivateNote(teamId, note),
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: privateNotesQuery(teamId, userId, projectId).queryKey,
        }),
      onError: (error: unknown) => toast.apiError(t('Could not remove the note'), error),
    },
    queryClient,
  )
  const confirm = useMutation(
    {
      mutationFn: (code: string) => confirmPrivateKey(teamId, code),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: projectKeys.all(teamId, userId) }),
      onError: (error: unknown) => toast.apiError(t('Could not trust this key'), error),
    },
    queryClient,
  )
  const data = notes.data
  const [removal, ask] = useState<string>()
  const removing = data?.items.find((note) => note.id === removal)
  const notice = data && KEY_NOTICE[data.key]?.()
  const code = data?.code

  return (
    <div className="space-y-2">
      <p className="text-[12px] text-secondary">
        {t(
          'Notes marked "Only me" are encrypted on your devices: only you read them, and the server keeps them encrypted. If every device in your vault is lost, they cannot be recovered.',
        )}{' '}
        {t(
          'Signing out keeps their key on this computer; removing this computer from your vault deletes it.',
        )}
      </p>
      {notice && <p className="text-[12px] text-warning">{notice}</p>}
      {(data?.key === 'unverified' || data?.key === 'restarted') && code && (
        <div className="space-y-1.5 rounded-lg border border-line-control p-2.5 text-[12px]">
          <p className="text-secondary">
            {data.key === 'restarted'
              ? t(
                  'Your private notes started over on another of your devices, and the notes from before are gone. Compare this code with the notes key code on that device.',
                )
              : t(
                  'Before this computer reads your private notes, compare this code with the notes key code on a device that already reads them.',
                )}
          </p>
          <p className="text-warning">
            {t(
              'If no other device of yours reads these notes, do not confirm: a code you cannot compare may not come from your devices.',
            )}
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-[11px]">{code}</code>
            <Button
              size="sm"
              variant="secondary"
              disabled={confirm.isPending}
              onClick={() => confirm.mutate(code)}
            >
              {t('Same code')}
            </Button>
          </div>
        </div>
      )}
      {data && ['unverified', 'notShared', 'changed'].includes(data.key) && (
        <PrivateStartOver teamId={teamId} userId={userId} />
      )}
      {data?.key === 'ready' && code && (
        <p className="text-[11px] text-tertiary">
          {t('Notes key code')}: <code>{code}</code>
        </p>
      )}
      {data?.rolledBack && (
        <p className="text-[12px] text-warning">
          {t('The server sent an older version of a private note than this computer already saw.')}
        </p>
      )}
      {(data?.items ?? []).map((note) => (
        <div
          key={note.id}
          className="flex items-start gap-2 rounded-lg bg-surface-sunken px-2.5 py-1.5"
        >
          <Lock aria-label={t('Only me')} className="mt-0.5 size-3 shrink-0 text-tertiary" />
          <span className="mt-0.5 shrink-0 text-[11px] uppercase text-tertiary">
            {note.kind === 'decision' ? t('Decision') : t('Note')}
          </span>
          <span id={`note-${note.id}`} className="min-w-0 flex-1 whitespace-pre-wrap text-[12px]">
            {note.text ?? (
              <span className="italic text-tertiary">
                {t('This note cannot be read on this computer.')}
              </span>
            )}
          </span>
          {note.text !== null && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('Edit')}
              aria-describedby={`note-${note.id}`}
              disabled={busy || drop.isPending}
              onClick={() => onEdit({ ...note, text: note.text ?? '' })}
            >
              <Pencil className="size-3.5" />
            </Button>
          )}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('Delete forever')}
            aria-describedby={`note-${note.id}`}
            disabled={busy || drop.isPending}
            onClick={() => ask(note.id)}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      ))}
      {removing && (
        <ConfirmDialog
          open
          destructive
          title={t('Delete this note?')}
          description={
            <>
              {removing.text && (
                <span className="mb-2 block whitespace-pre-wrap break-words">{removing.text}</span>
              )}
              {t('The note is deleted for good. This cannot be undone.')}
            </>
          }
          confirmLabel={t('Delete forever')}
          onClose={() => ask(undefined)}
          onConfirm={() => {
            ask(undefined)
            drop.mutate(removing)
          }}
        />
      )}
      {data?.key === 'ready' && (
        <>
          <p className="text-[12px] text-secondary">
            {t(
              'When you remove a device from your vault, your private notes move to a new key. What that device already read stays with it.',
            )}
          </p>
          <PrivateNoteDevices teamId={teamId} />
        </>
      )}
    </div>
  )
}

/** The person's other devices: one reads these notes only after they compare its code here. */
function PrivateNoteDevices({ teamId }: { teamId: string }) {
  const userId = useCurrentUser()?.id ?? ''
  const devices = useQuery(privateDevicesQuery(teamId, userId), queryClient)
  const trust = useMutation(
    {
      mutationFn: (device: PrivateDevice) => trustPrivateDevice(teamId, device),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: projectKeys.all(teamId, userId) }),
      onError: (error: unknown) => toast.apiError(t('Could not share your private notes'), error),
    },
    queryClient,
  )
  const others = (devices.data ?? []).filter((d) => !d.thisDevice && !d.reads)

  if (!others.length) return null

  return (
    <div className="space-y-1.5 rounded-lg border border-line-control p-2.5">
      <p className="text-[12px] text-secondary">
        {t(
          'Your other devices read these notes only after you compare their code. Check that the same code shows on that device, in its vault.',
        )}
      </p>
      {others.map((device) => (
        <div key={device.id} className="flex items-center gap-2 text-[12px]">
          <span className="min-w-0 flex-1 truncate">{device.name}</span>
          <code className="text-[11px] text-tertiary">{device.fingerprint}</code>
          <Button
            size="sm"
            variant="secondary"
            disabled={trust.isPending}
            onClick={() => trust.mutate(device)}
          >
            {t('Same code: let it read')}
          </Button>
        </div>
      ))}
    </div>
  )
}
