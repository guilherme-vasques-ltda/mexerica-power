import { PanelsTopLeft } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { useStorageCapabilities } from '../files/use-bot-files'
import { PublicLinksButton } from '../public-links/PublicLinksButton'
import { PAGES_SECTION } from '../settings/section-keys'
import { requestSettingsSection } from '../settings-link/openSettings'

import type { DriveTarget } from './contract'

/** What the person has on the web, from Drive: their pages, where the server has them, and the links. */
export function DriveLinks(props: {
  teamId: string
  userId: string
  initialTarget: DriveTarget | null
}) {
  const pages = useStorageCapabilities().pages === true

  return (
    <>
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
