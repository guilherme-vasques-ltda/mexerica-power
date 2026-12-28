// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useHelpMenu } from '../../components/sidebar/useHelpMenu'
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

/** The dot on the profile, whose menu opens Settings: an update is ready or there is news to read. */
export function ProfileNews() {
  const { update, changelog } = useHelpMenu()
  const news = changelog.unread ? t("What's new") : null
  const dot = update ? t('Update ready — version {version}', { version: update.version }) : news

  if (!dot) return null

  return (
    <StatusDot
      tone="unread"
      label={dot}
      className="pointer-events-none absolute right-0 top-0 ring-2 ring-[rgb(var(--color-appBg))]"
    />
  )
}
