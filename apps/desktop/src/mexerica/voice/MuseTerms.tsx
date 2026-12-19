import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { META_TERMS_URL, museNoticeChecked, museNoticeText } from './dictation-audio'
import { museTermsStep } from './dictation-offer'
import { voiceKey } from './use-voice'

/** Settings > Voice: the notice about Meta that Muse dictation needs, and whether it was accepted. */
export function MuseTermsCard({ userId }: { userId: string }) {
  const [accepting, setAccepting] = useState(false)
  const queryKey = [...voiceKey(userId), 'muse-terms']
  const terms = useQuery(
    { queryKey, queryFn: () => window.api.mexericaMuseTerms(), retry: false },
    queryClient,
  )
  const step = terms.data && museTermsStep(terms.data)
  const accept = async (version: number) => {
    setAccepting(true)
    try {
      queryClient.setQueryData(queryKey, await window.api.mexericaAcceptMuseTerms(version))
    } catch (error) {
      toast.apiError(t('Could not accept the notice'), error)
      void terms.refetch()
    } finally {
      setAccepting(false)
    }
  }

  return (
    <div role="note" className="mx-4 mb-3 space-y-1.5 rounded-lg bg-state-hover px-3 py-2">
      <p className="text-[12px] font-medium text-main">{t('Notice about Meta for Muse')}</p>
      <p className="text-[12px] text-secondary">{museNoticeText()}</p>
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
      {terms.isError && (
        <p role="status" className="text-[12px] text-error">
          {t('Could not load the notice. Try again later.')}
        </p>
      )}
      {step === 'upgrade' && (
        <p className="text-[12px] text-tertiary">{t('Update the app to use Muse.')}</p>
      )}
      {step === 'ready' && (
        <p className="text-[12px] text-tertiary">{t('You accepted this notice.')}</p>
      )}
      {step === 'ask' && terms.data && (
        <Button
          size="xs"
          variant="secondary"
          disabled={accepting}
          onClick={() => void accept(terms.data.version)}
        >
          {t('Accept')}
        </Button>
      )}
    </div>
  )
}
