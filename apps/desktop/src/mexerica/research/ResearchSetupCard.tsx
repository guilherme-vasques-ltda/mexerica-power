import { Globe } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { requestSettingsSection } from '../settings-link/openSettings'

import { RESEARCH_SETTINGS_SECTION } from './settings-nav'
import { useResearchOffer } from './use-research'

/** Says that a search did not run for lack of the person's own key, and opens where to add it. */
export function ResearchSetupCard() {
  const offer = useResearchOffer(useCurrentUser()?.id ?? '')

  // A server that cannot keep a key has no such page to open.
  if (!offer) return null

  return (
    <section
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-line-control p-3 text-sm"
    >
      <Globe aria-hidden className="size-4 shrink-0 text-action-primary" strokeWidth={2} />
      <p className="min-w-0 flex-1 basis-60 text-secondary">
        {t(
          'This routine did not search the internet. To allow it, add your Exa or Firecrawl key and turn it on for this Agent.',
        )}
      </p>
      <Button size="sm" onClick={() => requestSettingsSection(RESEARCH_SETTINGS_SECTION)}>
        {t('Open Web research')}
      </Button>
    </section>
  )
}
