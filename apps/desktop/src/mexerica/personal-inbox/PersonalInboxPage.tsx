import { useState } from 'react'

import { INBOX_SOURCE_NAMES } from '../../../shared/mexerica/personal-inbox'
import { CloudLogo } from '../../components/CloudLogo'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { AccountsSection } from '../connector-accounts/ConnectorAccountsPage'

import { inboxDescription, inboxTitle } from './card-copy'
import { noticeText } from './copy'
import { FollowLink } from './FollowLink'
import { useDisconnectInbox, usePersonalInbox, useStartInbox } from './queries'
import { needsNotice } from './view'

import type { InboxAccount } from '../../../shared/mexerica/personal-inbox'
import type { AccountView } from '../connector-accounts/types'

/** The person's own Slack and Asana accounts for the Inbox, apart from what their Agents use. */
export function PersonalInboxPage({ teamId }: { teamId: string }) {
  const read = usePersonalInbox(teamId)
  const start = useStartInbox(teamId)
  const disconnect = useDisconnectInbox(teamId)
  const [leaving, setLeaving] = useState<InboxAccount>()
  const view = (account: InboxAccount): AccountView => ({
    key: account.id,
    name: account.name,
    detail: [account.person, account.workspace].filter(Boolean).join(' · '),
    status: needsNotice(account)
      ? { text: noticeText(account), attention: true }
      : { text: t('Connected') },
    actions: account.status === 'reconnect' && (
      <Button
        type="button"
        size="sm"
        disabled={start.isPending}
        onClick={() => start.mutate({ source: account.source, accountId: account.id })}
      >
        {t('Sign in again')}
      </Button>
    ),
    disconnect: { disabled: disconnect.isPending, onClick: () => setLeaving(account) },
  })

  return (
    <div className="space-y-5 px-6 pb-8 pt-2 selectable">
      <div className="space-y-1">
        <h2 className="text-[18px] font-semibold text-main">{inboxTitle()}</h2>
        <p className="text-[13px] text-secondary">{inboxDescription(read.data)}</p>
      </div>
      {read.data?.sources
        .filter((source) => source.available)
        .map(({ source, followsLinks }) => (
          <div key={source} className="space-y-3">
            <AccountsSection
              title={INBOX_SOURCE_NAMES[source]}
              smallLogo={<CloudLogo provider={source} size={28} />}
              accounts={read.data!.accounts.filter((each) => each.source === source).map(view)}
              bots={[]}
              add={{ disabled: start.isPending, onClick: () => start.mutate({ source }) }}
              empty={t('No account connected yet.')}
            />
            {followsLinks && (
              <FollowLink
                teamId={teamId}
                accounts={read.data!.accounts.filter(
                  (each) => each.source === source && each.status === 'active',
                )}
              />
            )}
          </div>
        ))}
      <ConfirmDialog
        open={leaving !== undefined}
        title={t('Disconnect {name}?', { name: leaving?.name ?? '' })}
        description={t(
          'Its items leave your Inbox, along with what you read, dismissed or snoozed. Nothing changes at the service.',
        )}
        confirmLabel={t('Disconnect')}
        destructive
        onClose={() => setLeaving(undefined)}
        onConfirm={() => {
          if (leaving) disconnect.mutate({ id: leaving.id, source: leaving.source })
          setLeaving(undefined)
        }}
      />
    </div>
  )
}
