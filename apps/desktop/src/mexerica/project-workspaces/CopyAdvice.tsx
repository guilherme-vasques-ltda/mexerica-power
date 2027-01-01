import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale, t } from '../../i18n'
import { openBergaChat } from '../berga/client'
import { CouncilPreviewDialog } from '../berga/council/CouncilPreviewDialog'
import { emptyCouncilDraft } from '../berga/council/model'
import { useCouncilAvailable, useCouncilSettings } from '../berga/council/queries'

import type { CouncilDraft, CouncilScope } from '../../../shared/mexerica/council'

type Props = { teamId: string; onOpen: (sessionId: string) => void; counts: number[] }

export function CopyAdvice(props: Props) {
  const user = useCurrentUser()
  const scope = { teamId: props.teamId, userId: user?.id ?? '' }
  const offered = useCouncilAvailable(scope)

  return offered && user ? <Advice key={user.id} {...props} scope={scope} /> : null
}

function Advice({ scope, onOpen, counts }: Props & { scope: CouncilScope }) {
  const settings = useCouncilSettings(scope)
  const [draft, setDraft] = useState<CouncilDraft>()
  const [busy, setBusy] = useState(false)

  if (settings.isError || !settings.data?.enabled) return null
  const ask = async () => {
    setBusy(true)
    try {
      const session = await openBergaChat(scope.teamId, locale)

      // No path, file, prompt or session from the two copies goes to the reviewers.
      setDraft({
        ...emptyCouncilDraft(session, locale),
        question: t('Which version should I keep and what should I test first?'),
        facts: counts.map(
          (count, index) =>
            [t('Option A'), t('Option B')][index] + ' · ' + t('{count} files changed', { count }),
        ),
        options: [],
      })
    } catch (error) {
      toast.apiError(t('Could not open Berga'), error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void ask()}>
        {t('Ask for advice')}
      </Button>
      {draft && (
        <CouncilPreviewDialog
          scope={scope}
          draft={draft}
          onDraft={setDraft}
          onClose={() => setDraft(undefined)}
          onConfirmed={() => {
            setDraft(undefined)
            onOpen(draft.originSessionId)
          }}
        />
      )}
    </>
  )
}
