import { useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { useBotListing, useStorageCapabilities } from '../files/use-bot-files'

import { accepts, changeAsset, fileLimit, mediaSlots, picture } from './media'

import type { GameMedia, MediaSlot } from './media'

const label = {
  background: () => t('Game background'),
  hero: () => t('Player character'),
  gem: () => t('Gem'),
  hazard: () => t('Enemies'),
  voice: () => t('Voice'),
  hit: () => t('Hit sound'),
  pickup: () => t('Pickup sound'),
  win: () => t('Victory'),
}
const limits = () => t('Use PNG, JPEG, WebP, MP3 or WAV files up to 4 MB each and 16 MB in total.')

type Props = {
  bot: string
  teamId: string
  media: GameMedia
  change: (media: GameMedia) => void
}

export default function GameAssets({ bot, teamId, media, change }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [slot, choose] = useState<MediaSlot>('background')
  const [busy, setBusy] = useState(false)
  const [showFiles, show] = useState(false)
  const { botStorage } = useStorageCapabilities()
  const isPicture = picture(slot)
  const active = useRef({ bot, teamId, media, change })

  // A slow download must not overwrite a newly opened project or a newer revision.
  useLayoutEffect(() => {
    active.current = { bot, teamId, media, change }
  }, [bot, teamId, media, change])

  async function select(read?: () => Promise<Blob>) {
    if (busy) return

    setBusy(true)
    try {
      const next = await changeAsset(media, slot, await read?.())

      const current = active.current

      if (
        input.current &&
        current.bot === bot &&
        current.teamId === teamId &&
        current.media === media
      ) {
        show(false)
        current.change(next)
      }
    } catch (error) {
      if (input.current)
        toast.apiError(t('Could not load the game media'), error, { fallback: limits() })
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="space-y-2">
      <summary className="cursor-pointer font-semibold">
        {t('Game media')} · {Object.keys(media).length}/{mediaSlots.length}
      </summary>
      <AppSelect
        ariaLabel={t('Game media')}
        disabled={busy}
        value={slot}
        options={mediaSlots.map((key) => ({
          value: key,
          label: label[key](),
          description: media[key] ? t('Ready') : undefined,
        }))}
        onValueChange={(key) => {
          const next = mediaSlots.find((item) => item === key)

          if (next) choose(next)
          show(false)
        }}
      />
      {media[slot] &&
        (isPicture ? (
          <img
            className="max-h-24 max-w-full object-contain"
            alt={label[slot]()}
            src={media[slot]}
          />
        ) : (
          <audio
            className="max-w-full"
            controls
            preload="metadata"
            aria-label={label[slot]()}
            src={media[slot]}
          />
        ))}
      <input
        type="file"
        ref={input}
        hidden
        accept={accepts(slot).join(',')}
        onChange={(event) => {
          const file = event.target.files?.[0]

          event.target.value = ''
          if (file) void select(() => Promise.resolve(file))
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {isPicture ? t('Choose image') : t('Choose audio')}
        </Button>
        {botStorage && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            aria-expanded={showFiles}
            onClick={() => show(!showFiles)}
          >
            {t('Bot files')}
          </Button>
        )}
        {media[slot] && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void select()}>
            {isPicture ? t('Remove image') : t('Remove audio')}
          </Button>
        )}
      </div>
      {busy && <p role="status">{t('Loading…')}</p>}
      {showFiles && botStorage && (
        <BotMediaPicker bot={bot} teamId={teamId} slot={slot} busy={busy} select={select} />
      )}
      <p className="text-xs text-secondary">{limits()}</p>
    </details>
  )
}

function BotMediaPicker({
  bot,
  teamId,
  slot,
  busy,
  select,
}: Pick<Props, 'bot' | 'teamId'> & {
  slot: MediaSlot
  busy: boolean
  select: (read: () => Promise<Blob>) => Promise<void>
}) {
  const folder = picture(slot) ? 'artifacts' : 'gerados/audio'
  const files = useBotListing(teamId, bot, folder, true)
  const choices = (files.data?.files ?? [])
    .filter(
      (f) => f.state === 'ready' && accepts(slot).includes(f.contentType) && f.size <= fileLimit,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  return (
    <div className="max-h-40 space-y-1 overflow-y-auto">
      {files.isPending && <p role="status">{t('Loading…')}</p>}
      {files.isError && (
        <Button size="sm" variant="secondary" onClick={() => void files.refetch()}>
          {t('Retry')}
        </Button>
      )}
      {files.isSuccess && !choices.length && <p>{t('No matching files')}</p>}
      {choices.map((file) => (
        <Button
          key={file.id}
          size="sm"
          variant="ghost"
          className="w-full justify-start"
          disabled={busy}
          onClick={() =>
            void select(async () => {
              const bytes = await window.api.mexericaBotStorageBytes(teamId, bot, file.id)

              if (bytes?.length !== file.size) throw new Error('Missing media')

              return new Blob([new Uint8Array(bytes)], { type: file.contentType })
            })
          }
        >
          <span dir="auto" className="truncate">
            {file.name}
          </span>
        </Button>
      ))}
    </div>
  )
}
