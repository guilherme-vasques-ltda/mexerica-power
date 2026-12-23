// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Sun as SunIcon, Moon as MoonIcon, Monitor as MonitorIcon } from 'lucide-react'

import { AppSelect } from '../../components/ui/select'
import { UiIcon } from '../../components/ui/ui-icon'
import { useTheme } from '../../hooks/useTheme'
import { api } from '../../api'
import { LOCALES, locale, setLocale, t } from '../../i18n'
import { AppIconPicker } from '../../mexerica/AppIconPicker'
import { ComposerSendKeyPreference } from '../../mexerica/settings/ComposerSendKeyPreference'
import { MentionModelsPreference } from '../../mexerica/settings/MentionModelsPreference'
import { MobileSimulatorPreference } from '../../mexerica/settings/MobileSimulatorPreference'
import { SidebarCountersPreference } from '../../mexerica/settings/SidebarCountersPreference'
import { WhereYouLeftOffPreference } from '../../mexerica/settings/WhereYouLeftOffPreference'
import { StylePicker } from '../../mexerica/theme/StylePicker'
import { AuditLogView } from '../AuditLogView'
import { TeamMembersView } from '../TeamMembersView'

import { Field, SectionHeader } from './shared'

import type { UserInfo } from '../../types'
import type { ThemePreference } from '../../hooks/useTheme'
import type { JournalChatTarget } from '../../lib/journalEvent'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export function MembersSection({
  teamId,
  currentUserId,
}: {
  teamId: string | undefined
  currentUserId: string
}) {
  if (!teamId) {
    return (
      <div className="max-w-[640px] mx-auto py-10 px-8 text-[13px] text-tertiary">
        {t('No team selected.')}
      </div>
    )
  }

  return (
    <div className="flex-1 min-h-0">
      {/* No `filter` prop: the Settings overlay hides the main shell, so there
          is no toolbar search to drive it — the view renders its own instead. */}
      <TeamMembersView teamId={teamId} currentUserId={currentUserId} refreshKey={0} />
    </div>
  )
}

export function AuditSection({
  teamId,
  onOpenConversation,
}: {
  teamId: string | undefined
  onOpenConversation?: (sessionId: string, locate?: JournalChatTarget) => void
}) {
  if (!teamId) {
    return (
      <div className="max-w-[640px] mx-auto py-10 px-8 text-[13px] text-tertiary">
        {t('No team selected.')}
      </div>
    )
  }

  return (
    <div className="flex-1 min-h-0 min-w-0">
      {/* No `filter` prop: the Settings overlay has no toolbar to drive it, so
          the view renders its own search box instead. */}
      <AuditLogView teamId={teamId} refreshKey={0} onOpenConversation={onOpenConversation} />
    </div>
  )
}

const THEME_OPTIONS: { value: ThemePreference; label: string; icon: LucideIcon }[] = [
  { value: 'system', label: t('System'), icon: MonitorIcon },
  { value: 'light', label: t('Light'), icon: SunIcon },
  { value: 'dark', label: t('Dark'), icon: MoonIcon },
]

/** Desktop locale codes in the backend's saved-language spelling (MEP-402). */
function accountLanguage(code: string): string {
  if (code === 'zh-CN') return 'zh-Hans'
  if (code === 'zh-TW') return 'zh-Hant'

  return code
}

export function AppearanceSection({
  children,
  user,
  onUserUpdated,
}: {
  children?: ReactNode
  user?: UserInfo
  onUserUpdated?: (user: UserInfo) => void
}) {
  const { preference, setPreference } = useTheme()

  return (
    <div>
      <SectionHeader
        title={t('Appearance')}
        description={t('Choose how the app looks on this device.')}
      />
      <StylePicker />
      <Field label={t('Theme')}>
        <div className="grid grid-cols-3 gap-2">
          {THEME_OPTIONS.map((option) => {
            const active = preference === option.value

            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setPreference(option.value)}
                className={clsx(
                  'flex flex-col items-center justify-center gap-2 h-[88px] rounded-lg border text-[13px] font-medium transition-colors',
                  active
                    ? 'border-action-primary/70 bg-state-selected text-main'
                    : 'border-line-control bg-surface text-secondary hover:border-line-control hover:text-main',
                )}
              >
                <UiIcon
                  size={16}
                  icon={option.icon}
                  className={clsx('w-4 h-4', active ? 'text-primary' : 'text-tertiary')}
                />
                {option.label}
              </button>
            )
          })}
        </div>
      </Field>
      <div className="mt-5">
        <Field label={t('Language')}>
          <AppSelect
            value={locale}
            onValueChange={(next) => {
              const code = next as typeof locale

              // Save the choice on the account first (errors and push follow
              // it everywhere), then switch this window. A failed save still
              // switches locally; the server keeps the previous language.
              void (async () => {
                if (user) {
                  try {
                    const saved = await api.authUpdateProfile({
                      name: user.name,
                      username: user.username,
                      avatarURL: user.avatarURL ?? '',
                      language: accountLanguage(code),
                    })

                    onUserUpdated?.(saved)
                  } catch {
                    // Local switch below still applies.
                  }
                }
                setLocale(code)
              })()
            }}
            options={LOCALES.map((l) => ({ value: l.code, label: l.name }))}
            ariaLabel={t('Language')}
          />
        </Field>
      </div>
      {children}
      <SidebarCountersPreference />
      <WhereYouLeftOffPreference />
      <MentionModelsPreference />
      <ComposerSendKeyPreference />
      <MobileSimulatorPreference />
      <AppIconPicker />
    </div>
  )
}
