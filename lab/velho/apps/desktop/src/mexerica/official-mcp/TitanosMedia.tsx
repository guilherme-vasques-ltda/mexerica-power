import { useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { MediaResult } from '../../../shared/mexerica/official-mcp'
import type { OwnBot } from '../connector-accounts/types'

type Props = { teamId: string; connection: string; name: string; bots: OwnBot[] }

export function TitanosMedia(props: Props) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={!props.bots.length}
        onClick={() => setOpen(true)}
      >
        {t('Private upload')}
      </Button>
      {open && <Transfer {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

function Transfer({ teamId, connection, name, bots, onClose }: Props & { onClose: () => void }) {
  const picker = useRef<HTMLInputElement>(null)
  const [botId, setBot] = useState(bots.length === 1 ? bots[0].sessionId : '')
  const [selection, setSelection] = useState<{ file: File; id: string }>()
  const [result, setResult] = useState<MediaResult>()
  const [busy, setBusy] = useState(false)
  const allowed = bots.some((bot) => bot.sessionId === botId)
  const done = result?.status === 'completed'
  const locked = busy || Boolean(result)
  const send = async () => {
    if (!selection || !allowed || busy || done) return
    setBusy(true)
    try {
      const bytes = new Uint8Array(await selection.file.arrayBuffer())
      const answer = await window.api.mexericaTitanosMedia({
        teamId,
        connection,
        botId,
        selection: selection.id,
        step: result?.uploadId ?? 'prepare',
        bytes,
      })

      setResult(answer)
    } catch {
      toast.error(t('Could not upload the file'), t('Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      appearance="prompt"
      title={t('Private upload')}
      description={name}
      onClose={busy ? undefined : onClose}
    >
      <div className="space-y-3 px-4 py-3 text-sm text-main">
        {!done && (
          <>
            <p className="text-secondary">
              {t('Confirm this image in Titanos, then return to send it to your private library.')}
            </p>
            <AppSelect
              ariaLabel={t('Choose a Bot')}
              placeholder={t('Choose a Bot')}
              value={allowed ? botId : ''}
              disabled={locked}
              onValueChange={setBot}
              options={bots.map((bot) => ({ value: bot.sessionId, label: bot.title }))}
            />
            <input
              ref={picker}
              hidden
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => {
                const file = event.target.files?.[0]

                event.target.value = ''
                if (!file) return
                const valid =
                  file.size > 0 &&
                  file.size <= 5 * 1024 * 1024 &&
                  ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)

                setSelection(valid ? { file, id: crypto.randomUUID() } : undefined)
                if (!valid)
                  toast.error(t('Could not upload the file'), 'JPEG · PNG · WebP · ≤ 5 MiB')
              }}
            />
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={locked}
                onClick={() => picker.current?.click()}
              >
                {t('Choose file')}
              </Button>
              <span className="min-w-0 truncate text-secondary" dir="auto">
                {selection ? selection.file.name : 'JPEG · PNG · WebP · ≤ 5 MiB'}
              </span>
            </div>
          </>
        )}
        <div role="status" className="break-all">
          {done ? (
            <>
              {t('Uploaded')} · <bdi>{result.assetId}</bdi>
            </>
          ) : busy || result?.status === 'processing' ? (
            t('Loading…')
          ) : result ? (
            t('Waiting for confirmation')
          ) : null}
        </div>
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            disabled={busy}
            variant={done ? 'primary' : 'secondary'}
            onClick={onClose}
          >
            {done ? t('Done') : t('Cancel')}
          </Button>
          {!done && (
            <Button
              type="button"
              disabled={!selection || !allowed || busy}
              onClick={() => void send()}
            >
              {result ? t('Send') : t('Confirm in Titanos')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
