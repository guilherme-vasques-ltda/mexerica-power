import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { META_TERMS_URL, museNoticeChecked, museNoticeKey, museNoticeText } from './dictation-audio'
import { museTermsStep } from './dictation-offer'
import { voiceKey } from './use-voice'

type MuseTerms = { version: number; accepted: boolean }

/** Settings > Voice: the notice about Meta that Muse dictation needs, accepted or withdrawn here. */
export function MuseTermsCard({ userId }: { userId: string }) {
  const [busy, setBusy] = useState(false)
  const queryKey = [...voiceKey(userId), 'muse-terms']
  const terms = useQuery(
    { queryKey, queryFn: () => window.api.mexericaMuseTerms(), retry: false },
    queryClient,
  )
  const change = async (send: () => Promise<MuseTerms>, failure: string) => {
    setBusy(true)
    try {
      queryClient.setQueryData(queryKey, await send())
    } catch (error) {
      toast.apiError(failure, error)
      void terms.refetch()
    } finally {
      setBusy(false)
    }
  }

  return (
    <MuseTermsNotice
      terms={terms.data}
      failed={terms.isError}
      busy={busy}
      onAccept={(version) =>
        void change(
          () => window.api.mexericaAcceptMuseTerms(version),
          t('Could not accept the notice'),
        )
      }
      onRevoke={() =>
        void change(() => window.api.mexericaRevokeMuseTerms(), t('Could not withdraw acceptance'))
      }
    />
  )
}

/**
 * The notice itself, for any screen that offers Muse: only the version this app shows can be
 * accepted, and an acceptance can be withdrawn at any time.
 */
export function MuseTermsNotice({
  terms,
  failed,
  busy,
  onAccept,
  onRevoke,
}: {
  terms: MuseTerms | undefined
  failed: boolean
  busy: boolean
  onAccept: (version: number) => void
  onRevoke: () => void
}) {
  const step = terms && museTermsStep(terms)

  return (
    <div role="note" className="mx-4 mb-3 space-y-1.5 rounded-lg bg-state-hover px-3 py-2">
      <p className="text-[12px] font-medium text-main">{t('Notice about Meta for Muse')}</p>
      <p className="text-[12px] text-secondary">{museNoticeText()}</p>
      <p className="text-[12px] text-secondary">{museNoticeKey()}</p>
      <a
        href={META_TERMS_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="flex w-fit items-center gap-1.5 text-xs text-secondary hover:text-main hover:underline"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        {t("Read Meta's terms")}
      </a>
      <p className="text-[11px] text-tertiary">{museNoticeChecked()}</p>
      {failed && (
        <p role="status" className="text-[12px] text-error">
          {t('Could not load the notice. Try again later.')}
        </p>
      )}
      <div role="status" className="space-y-1.5">
        {step === 'upgrade' && (
          <p className="text-[12px] text-tertiary">{t('Update the app to use Muse.')}</p>
        )}
        {step === 'server' && (
          <p className="text-[12px] text-tertiary">
            {t('This server needs an update to use Muse.')}
          </p>
        )}
        {step === 'ready' && (
          <>
            <p className="text-[12px] text-tertiary">{t('You accepted this notice.')}</p>
            <p className="text-[12px] text-tertiary">
              {t('Withdrawing stops future sends; audio that already reached Meta is not deleted.')}
            </p>
          </>
        )}
        {step === 'ask' && (
          <p className="text-[12px] text-tertiary">
            {t('Muse dictation stays off until you accept.')}
          </p>
        )}
      </div>
      {step === 'ready' && (
        <Button size="xs" variant="secondary" disabled={busy} onClick={onRevoke}>
          {t('Withdraw acceptance')}
        </Button>
      )}
      {step === 'ask' && terms && (
        <Button
          size="xs"
          variant="secondary"
          disabled={busy}
          onClick={() => onAccept(terms.version)}
        >
          {t('Accept')}
        </Button>
      )}
    </div>
  )
}
