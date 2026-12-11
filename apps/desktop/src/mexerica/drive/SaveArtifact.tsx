import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { createDocument } from './client'
import { openDriveDocument } from './open'
import { useDriveEnabled } from './useDriveEnabled'

export function SaveArtifact({
  teamId,
  title,
  content,
}: {
  teamId: string
  title: string
  content: string
}) {
  const enabled = useDriveEnabled()
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState('')

  if (!enabled) return null

  async function save() {
    if (saved) return openDriveDocument(teamId, saved)
    setBusy(true)
    try {
      const doc = await createDocument(teamId, {
        scope: 'personal',
        title: title
          .replace(/[\r\n]+/gu, ' ')
          .trim()
          .slice(0, 160),
        content,
        folder: '',
        template: false,
      })

      setSaved(doc.id)
      openDriveDocument(teamId, doc.id)
    } catch (error) {
      toast.apiError(t('Could not save to Drive'), error, { fallback: t('Try again.') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      className="relative z-10 rounded-md border border-line-control px-2 py-1 text-xs text-secondary hover:bg-state-hover"
      disabled={busy}
      onClick={() => void save()}
    >
      {saved ? t('Open in Drive') : t('Save to Drive')}
    </button>
  )
}
