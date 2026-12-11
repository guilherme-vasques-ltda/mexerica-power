import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { createDocument } from './client'
import { openDriveDocument } from './open'
import { useDriveEnabled } from './useDriveEnabled'

type Source = { teamId: string; title: string; content: string; source: string }

// Cards are virtualized. Keep only the mapping to a saved id in this window,
// scoped to the signed-in user and the exact artifact revision, never its text.
const recent = new Map<string, string>()

export function SaveArtifact(props: Source) {
  const enabled = useDriveEnabled()
  const user = useCurrentUser()

  if (!enabled || !user) return null
  const identity = JSON.stringify([user.id, props.teamId, props.source])

  return <SaveButton {...props} key={identity} identity={identity} />
}

function SaveButton({ teamId, title, content, identity }: Source & { identity: string }) {
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(() => recent.get(identity) ?? '')

  async function save() {
    const known = recent.get(identity) ?? saved

    if (known) return openDriveDocument(teamId, known)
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

      recent.set(identity, doc.id)
      if (recent.size > 128) recent.delete(recent.keys().next().value!)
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
