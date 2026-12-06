import { FileText, Film, ImageIcon, Mic } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { AppSelect } from '../../components/ui/select'
import { fileCount, shortDate, size } from '../files/labels'

import { contactName } from './conversation-format'
import { arrivedAt, inPeriod, kindOf, PERIODS, totalBytes } from './media'
import { ReadFailed } from './ReadFailed'
import { SavedMedia } from './SavedMedia'
import { periodText, waText } from './texts'
import { useWhatsappContacts } from './use-whatsapp'
import { useRemoveMedia, useWhatsappMedia } from './use-media'

import type { StoredFile } from '../files/contract'
import type { Period } from './media'
import type { MediaKind } from './messages'

type KindFilter = 'all' | MediaKind

const KIND_FILTERS: readonly KindFilter[] = ['all', 'image', 'audio', 'video', 'document']
const ALL_CONTACTS = ''

const KIND_ICON = { image: ImageIcon, audio: Mic, video: Film, document: FileText } as const

function Tile({
  teamId,
  bot,
  file,
  conversation,
  selected,
  onSelect,
}: {
  teamId: string
  bot: string
  file: StoredFile
  conversation: string
  selected: boolean
  onSelect: (selected: boolean) => void
}) {
  const kind = kindOf(file.contentType)
  const Icon = KIND_ICON[kind]

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-line-control bg-surface-raised p-2">
      <div className="flex items-center gap-2">
        <Checkbox
          checked={selected}
          aria-label={waText.selectMedia(file.name)}
          onCheckedChange={onSelect}
        />
        <Icon className="size-3.5 shrink-0 text-secondary" strokeWidth={1.8} />
        <span className="min-w-0 flex-1 truncate text-xs text-secondary">
          {conversation} · {shortDate(arrivedAt(file))}
        </span>
      </div>
      <SavedMedia
        teamId={teamId}
        bot={bot}
        kind={kind}
        file={{ fileId: file.id, name: file.name, size: file.size, contentType: file.contentType }}
      />
    </li>
  )
}

/**
 * "Media": every WhatsApp media the bot saved, filtered by kind, conversation and date, and
 * removed in bulk from the bot's storage only, never from WhatsApp itself.
 */
export function WhatsappMedia({ teamId, bot }: { teamId: string; bot: string }) {
  const media = useWhatsappMedia(teamId, bot)
  const contacts = (useWhatsappContacts(teamId, bot).data?.pages ?? []).flatMap(
    (page) => page?.contacts ?? [],
  )
  const remove = useRemoveMedia(teamId, bot)
  const [kind, setKind] = useState<KindFilter>('all')
  const [contactId, setContactId] = useState(ALL_CONTACTS)
  const [period, setPeriod] = useState<Period>('any')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [confirming, setConfirming] = useState(false)

  if (media.isError && !media.data)
    return <ReadFailed text={waText.mediaListFailed()} onRetry={() => void media.refetch()} />
  const names = new Map(contacts.map((contact) => [contact.id, contactName(contact)]))
  const conversationOf = (file: StoredFile) =>
    names.get(file.whatsapp?.contactId ?? '') ?? waText.otherConversation()
  const shown = media.files.filter(
    (file) =>
      (kind === 'all' || kindOf(file.contentType) === kind) &&
      (contactId === ALL_CONTACTS || file.whatsapp?.contactId === contactId) &&
      inPeriod(file, period),
  )
  const chosen = media.files.filter((file) => selected.has(file.id))
  const withMedia = new Set(media.files.map((file) => file.whatsapp?.contactId))
  const select = (ids: string[], on: boolean) =>
    setSelected((current) => {
      const next = new Set(current)

      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }

      return next
    })

  return (
    <div className="flex h-[70vh] min-h-0 flex-col">
      <div className="space-y-2 border-b border-line-control p-3">
        <p className="text-xs text-secondary">{waText.mediaKept()}</p>
        <p className="text-[13px] text-main" data-testid="media-total">
          {fileCount(media.files.length)} · {size(totalBytes(media.files))}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1" role="group">
            {KIND_FILTERS.map((name) => (
              <Button
                key={name}
                size="xs"
                variant={kind === name ? 'secondary' : 'ghost'}
                aria-pressed={kind === name}
                onClick={() => setKind(name)}
              >
                {kindFilterText(name)}
              </Button>
            ))}
          </div>
          <AppSelect
            size="sm"
            ariaLabel={waText.byConversation()}
            value={contactId}
            onValueChange={setContactId}
            options={[
              { value: ALL_CONTACTS, label: waText.allConversations() },
              ...contacts
                .filter((contact) => withMedia.has(contact.id))
                .map((contact) => ({ value: contact.id, label: contactName(contact) })),
            ]}
          />
          <AppSelect
            size="sm"
            ariaLabel={waText.byPeriod()}
            value={period}
            onValueChange={(value) => setPeriod(value as Period)}
            options={PERIODS.map((value) => ({ value, label: periodText[value]() }))}
          />
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="xs"
            variant="ghost"
            disabled={!shown.length}
            onClick={() =>
              select(
                shown.map((file) => file.id),
                true,
              )
            }
          >
            {waText.selectAll()}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={!selected.size}
            onClick={() => setSelected(new Set())}
          >
            {waText.clearSelection()}
          </Button>
          <span className="flex-1 text-xs text-secondary">
            {chosen.length > 0 && waText.selectedMedia(chosen.length, size(totalBytes(chosen)))}
          </span>
          <Button
            size="sm"
            variant="destructive"
            disabled={!chosen.length || remove.isPending}
            onClick={() => setConfirming(true)}
          >
            {waText.remove()}
          </Button>
        </div>
        {media.isError && (
          <ReadFailed text={waText.mediaListFailed()} onRetry={() => void media.refetch()} />
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {!media.data ? (
          <p className="text-xs text-secondary">{waText.mediaLoading()}</p>
        ) : !shown.length ? (
          <p className="text-xs text-secondary">
            {media.files.length ? waText.noMediaMatch() : waText.noMedia()}
          </p>
        ) : (
          <ul className="grid grid-cols-3 gap-2">
            {shown.map((file) => (
              <Tile
                key={file.id}
                teamId={teamId}
                bot={bot}
                file={file}
                conversation={conversationOf(file)}
                selected={selected.has(file.id)}
                onSelect={(on) => select([file.id], on)}
              />
            ))}
          </ul>
        )}
      </div>
      <AppAlertDialog
        open={confirming}
        destructive
        title={waText.removeMediaTitle(chosen.length, size(totalBytes(chosen)))}
        description={waText.removeMediaBody()}
        confirmLabel={waText.remove()}
        onConfirm={async () => {
          const { failed } = await remove.mutateAsync(chosen.map((file) => file.id))

          setSelected(new Set(failed))
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  )
}

function kindFilterText(kind: KindFilter) {
  if (kind === 'all') return waText.filterAll()
  if (kind === 'image') return waText.photos()
  if (kind === 'audio') return waText.audios()
  if (kind === 'video') return waText.videos()

  return waText.documents()
}
