// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'
import { Workflow } from 'lucide-react'

import { SidebarPageTabs } from '../../components/sidebar/SidebarPageTabs'
import { t } from '../../i18n'

import type { ComponentProps } from 'react'

/** One live tablist for the team, even as the list collapses into the rail. */
export function TeamFooter({
  tabs,
  calendar,
}: {
  tabs: ComponentProps<typeof SidebarPageTabs>
  calendar?: { active: boolean; onOpen: () => void }
}) {
  return (
    <div
      data-team-footer=""
      className="titlebar-no-drag mx-2.5 flex shrink-0 items-center gap-1 border-t border-line-control/60 py-1.5"
    >
      <SidebarPageTabs {...tabs} inboxLabel={t('Inbox|team footer')} />
      {calendar && (
        <BaseButton
          className={clsx('sidebar-page-indicator', calendar.active && 'is-active')}
          onClick={calendar.onOpen}
          aria-label={t('Automations')}
          aria-pressed={calendar.active}
          title={t('Automation calendar')}
        >
          <Workflow aria-hidden />
          <span>{t('Automations')}</span>
        </BaseButton>
      )}
    </div>
  )
}
