import { BookOpen, PanelsTopLeft } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { useStorageCapabilities } from '../files/use-bot-files'
import { PublicLinksButton } from '../public-links/PublicLinksButton'
import { PAGES_SECTION, WIKI_SECTION } from '../settings/section-keys'
import { requestSettingsSection } from '../settings-link/openSettings'

import type { DriveTarget } from './contract'

/** What lives beside the files: the team's Wiki, the person's pages and their public links. */
export function DriveLinks(props: {
  teamId: string
  userId: string
  initialTarget: DriveTarget | null
}) {
  const pages = useStorageCapabilities().pages === true

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => requestSettingsSection(WIKI_SECTION)}>
        <BookOpen aria-hidden className="size-4" />
        {t('Team Wiki')}
      </Button>
      {pages && (
        <Button size="sm" variant="secondary" onClick={() => requestSettingsSection(PAGES_SECTION)}>
          <PanelsTopLeft aria-hidden className="size-4" />
          {t('My pages')}
        </Button>
      )}
      <PublicLinksButton {...props} />
    </>
  )
}
