// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Settings } from 'lucide-react'
import { useId } from 'react'

import { useHelpMenu } from '../../components/sidebar/useHelpMenu'
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

import { RailButton } from './RailButton'

export type SettingsMenuProps = {
  /** Shown only with a team; without one, Settings stays in the profile menu. */
  onOpenSettings?: () => void
  /** Settings on its first section, where ⌘, lands too. */
  onOpenUserSettings?: () => void
}

/**
 * The rail's gear: the one way into Settings (MEP-494), where Help, the team's
 * pages and the computers now live. The dot that marked the help button for a
 * ready update or unread news marks the gear.
 */
export function SettingsMenu({ onOpenSettings, onOpenUserSettings }: SettingsMenuProps) {
  const { update, changelog } = useHelpMenu()
  const dotId = useId()
  const news = changelog.unread ? t("What's new") : null
  const dot = update ? t('Update ready — version {version}', { version: update.version }) : news
  const open = onOpenSettings && (onOpenUserSettings ?? onOpenSettings)

  if (!open) return null

  return (
    <RailButton
      data-tour-target="settings"
      label={t('Settings')}
      shortcut="mod+,"
      icon={<Settings strokeWidth={1.8} />}
      aria-describedby={dot ? dotId : undefined}
      onClick={() => open()}
      badge={
        dot && (
          <StatusDot id={dotId} tone="unread" label={dot} className="absolute right-1.5 top-1.5" />
        )
      }
    />
  )
}
