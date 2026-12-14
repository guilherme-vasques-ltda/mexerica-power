import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { BergaFace } from '../berga/Welcome'
import { createGroup, placeTask } from '../projects/client'

import { dismissSuggestion, dismissedSuggestions, suggestGroup } from './suggest'

import type { AreaGroupView } from './model'

/** "Berga suggests gathering these in a group": one tap makes it, or it goes away for good. */
export function BergaSuggestion({
  teamId,
  projectId,
  views,
  onChanged,
}: {
  teamId: string
  projectId: string
  views: AreaGroupView[]
  onChanged: () => Promise<unknown>
}) {
  const [dismissed, setDismissed] = useState(dismissedSuggestions)
  const [busy, setBusy] = useState(false)
  const suggestion = suggestGroup(views, dismissed)

  if (!suggestion) return null
  const accept = async () => {
    if (busy) return
    setBusy(true)
    try {
      const groupId = await createGroup(teamId, projectId, suggestion.name)

      if (!groupId) throw new Error('No group')
      for (const task of suggestion.tasks) await placeTask(teamId, projectId, task.ref, groupId)
    } catch (error) {
      toast.apiError(t('Could not gather the tasks'), error)
    } finally {
      setBusy(false)
      await onChanged()
    }
  }
  const dismiss = () => {
    dismissSuggestion(suggestion.key)
    setDismissed(dismissedSuggestions())
  }

  return (
    <section className="projects-suggestion" aria-label={t('Suggestion from Berga')}>
      <BergaFace />
      <div>
        <p>
          {t('Berga suggests gathering {count} loose tasks in “{name}”:', {
            count: suggestion.tasks.length,
            name: suggestion.name,
          })}
        </p>
        <ul>
          {suggestion.tasks.map((task) => (
            <li key={task.ref}>{task.title}</li>
          ))}
        </ul>
        <div className="flex gap-2">
          <button
            type="button"
            className="plugin-button primary"
            disabled={busy}
            onClick={() => void accept()}
          >
            {t('Gather them')}
          </button>
          <button type="button" className="plugin-button" disabled={busy} onClick={dismiss}>
            {t('No, thanks')}
          </button>
        </div>
      </div>
    </section>
  )
}
