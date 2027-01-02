import { ImageDown } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { useTeamUsageQuery } from '../../lib/query/usage'
import { LoadFailed } from '../../views/settings/shared'

import { ModalBody } from '../dialog/ModalLayout'
import { saveMotion } from '../motion/media/index'

import { HEIGHT, WIDTH, paintUsageImage, usageImageLabels } from './paint'
import { usageImageSummary, usageImageWindow } from './summary'

import type { UsageImage } from './summary'

export function UsageImageButton({ teamId }: { teamId: string }) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <ImageDown aria-hidden className="size-4" />
        {t('Prepare usage image')}
      </Button>
      {open && <UsageImageDialog teamId={teamId} onClose={() => setOpen(false)} />}
    </>
  )
}

function UsageImageDialog({ teamId, onClose }: { teamId: string; onClose: () => void }) {
  const [period] = useState(() => usageImageWindow(new Date()))
  const usage = useTeamUsageQuery(teamId, period.query, false)
  const state = useMemo(
    () => usage.data && usageImageSummary(period.days, usage.data.rows),
    [period.days, usage.data],
  )
  let body

  if (usage.isError || (usage.data && state === undefined)) {
    body = (
      <LoadFailed message={t('Couldn’t load token usage.')} onRetry={() => void usage.refetch()} />
    )
  } else if (usage.isPending || usage.isFetching) {
    body = (
      <p role="status" className="m-0 text-secondary">
        {t('Loading token usage')}
      </p>
    )
  } else if (state === null) {
    body = (
      <p role="status" className="m-0 text-secondary">
        {t('No usage records in this period.')}
      </p>
    )
  } else if (state) {
    body = <UsageImagePreview image={state} />
  }

  return (
    <Modal
      open
      title={t('Usage image preview')}
      onClose={onClose}
      width={820}
      headerInset="wide"
      focusFirstControl={false}
    >
      <ModalBody className="space-y-3 text-[13px]">{body}</ModalBody>
    </Modal>
  )
}

function UsageImagePreview({ image }: { image: UsageImage }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const { title, range, days, count } = usageImageLabels(image)

  useLayoutEffect(() => {
    setReady(Boolean(canvas.current && paintUsageImage(canvas.current, image)))
  }, [image])

  const save = async () => {
    const preview = canvas.current

    if (!preview || saving || !ready) return
    setSaving(true)
    try {
      const png = await new Promise<Blob | null>((resolve) => preview.toBlob(resolve, 'image/png'))

      if (!preview.isConnected) return
      if (!png) throw new Error('PNG unavailable')
      await saveMotion(png, 'mexerica-usage')
    } catch (error) {
      toast.apiError(t('Could not prepare the image.'), error, { fallback: t('Try again.') })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <canvas
        ref={canvas}
        width={WIDTH}
        height={HEIGHT}
        role="img"
        aria-label={`${title} · ${range} · ${days} · ${count}`}
        className="h-auto w-full rounded-lg"
      />
      {!ready && (
        <p role="status" className="m-0 text-secondary">
          {t('Could not prepare the image.')}
        </p>
      )}
      <div className="flex justify-end">
        <Button size="sm" disabled={!ready || saving} onClick={() => void save()}>
          {t('Download PNG')}
        </Button>
      </div>
    </>
  )
}
