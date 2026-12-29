// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useReadyUpdate } from '../../components/useReadyUpdate'
import { StatusDot } from '../../components/ui/status-dot'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { useUnreadNews } from '../whats-new/seen'

/** The dot on the profile, whose menu opens Settings: an update is ready or there is news to read. */
export function ProfileNews() {
  const update = useReadyUpdate()
  const unread = useUnreadNews(useCurrentUser()?.id)
  const news = unread.length > 0 ? t("What's new") : null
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
