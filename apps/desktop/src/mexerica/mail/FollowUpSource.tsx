import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { modeLabel } from './follow-up-label'
import { followUpPeer } from './follow-up-peer'
import { Schedule } from './FollowUpButton'
import { useMailAccounts, useMailFolders, useMailMessage, useMailList } from './queries'

import type { MailAccount } from '../../../shared/mexerica/mail-contract'
import type { FollowUpIntent } from '../../../shared/mexerica/mail-follow-ups'
import type { MailScope } from './client'

type Prepare = Extract<FollowUpIntent, { action: 'prepare' }>

export function FollowUpSource({
  scope,
  close,
  intent,
  managed,
}: {
  scope: MailScope
  close: () => void
  intent: Prepare
  managed: boolean
}) {
  const accounts = useMailAccounts(scope)
  const [accountId, setAccount] = useState('')
  const [direction, setDirection] = useState(
    intent.mode === 'mine' ? 'mine' : intent.mode ? 'sent' : '',
  )
  const usable = accounts.data?.filter(
    (item) =>
      item.provider === 'gmail' &&
      item.direct?.includes('read') &&
      item.status === 'connected' &&
      !item.off,
  )
  const selected = usable?.find((account) => account.id === accountId)
  const [messageId, setMessage] = useState('')

  if (selected && messageId)
    return (
      <CheckSource
        scope={scope}
        account={selected}
        messageId={messageId}
        intent={intent}
        close={close}
        back={() => setMessage('')}
        managed={managed}
      />
    )

  return (
    <Modal open title={t('Choose follow-up email')} onClose={close}>
      <ModalBody className="space-y-3">
        {accounts.isPending && <p role="status">{t('Loading…')}</p>}
        {accounts.isError && (
          <Button variant="secondary" onClick={() => void accounts.refetch()}>
            {t('Retry')}
          </Button>
        )}
        {accounts.isSuccess && !usable?.length && (
          <p>{t('Connect Gmail with read access to use follow-ups.')}</p>
        )}
        {Boolean(usable?.length) && (
          <>
            <AppSelect
              ariaLabel={t('Account')}
              placeholder={t('Account')}
              value={accountId}
              onValueChange={setAccount}
              options={usable.map((account) => ({
                label: <bdi>{account.address}</bdi>,
                value: account.id,
              }))}
            />
            <AppSelect
              ariaLabel={t('Folder')}
              placeholder={t('Folder')}
              value={direction}
              onValueChange={setDirection}
              options={[
                { label: t('Inbox'), value: 'mine', description: modeLabel('mine') },
                { label: t('Sent|mail'), value: 'sent', description: modeLabel('reply') },
              ]}
            />
          </>
        )}
        {selected && direction && (
          <SourceFolder
            key={selected.id + direction}
            scope={scope}
            account={selected}
            role={direction === 'mine' ? 'inbox' : 'sent'}
            choose={setMessage}
          />
        )}
      </ModalBody>
    </Modal>
  )
}

function SourceFolder({
  scope,
  account,
  role,
  choose,
}: {
  scope: MailScope
  account: MailAccount
  role: 'inbox' | 'sent'
  choose: (id: string) => void
}) {
  const folders = useMailFolders(scope, account)
  const folder = folders.data?.find((item) => item.role === role)?.path

  if (folders.isPending) return <p role="status">{t('Loading…')}</p>
  if (folders.isError)
    return (
      <Button variant="secondary" onClick={() => void folders.refetch()}>
        {t('Retry')}
      </Button>
    )
  if (!folder) return <p>{t('Email follow-ups are unavailable.')}</p>

  return (
    <Sources scope={scope} accountId={account.id} folder={folder} role={role} choose={choose} />
  )
}

function Sources({
  scope,
  accountId,
  folder,
  role,
  choose,
}: {
  scope: MailScope
  accountId: string
  folder: string
  role: 'inbox' | 'sent'
  choose: (id: string) => void
}) {
  const listing = useMailList(scope, { accountId, folder, gmail: true }, '')
  const messages = listing.data?.pages.flatMap((page) => page.messages) ?? []

  if (listing.isPending) return <p role="status">{t('Loading…')}</p>
  if (listing.isError && !listing.data)
    return (
      <Button variant="secondary" onClick={() => void listing.refetch()}>
        {t('Retry')}
      </Button>
    )
  if (!messages.length) return <p>{t('No messages here.')}</p>

  return (
    <>
      <ul className="space-y-1">
        {messages.map((message) => {
          const date = new Date(message.date)
          const people = (role === 'inbox' ? message.from : message.to).map(
            (person) => person.name || person.address,
          )

          return (
            <li key={message.id}>
              <Button
                variant="ghost"
                className="h-auto w-full justify-start text-start whitespace-normal"
                onClick={() => choose(message.id)}
              >
                <span className="min-w-0 break-words">
                  <span className="block" dir="auto">
                    {message.subject || t('(no subject)')}
                  </span>
                  <span className="block text-xs text-secondary">
                    <bdi>{people.join(', ')}</bdi>
                    {!Number.isNaN(date.getTime()) && <> · {date.toLocaleDateString()}</>}
                  </span>
                </span>
              </Button>
            </li>
          )
        })}
      </ul>
      {listing.hasNextPage && (
        <Button
          variant="secondary"
          disabled={listing.isFetchingNextPage}
          onClick={() => void listing.fetchNextPage()}
        >
          {listing.isFetchNextPageError ? t('Retry') : t('Load more')}
        </Button>
      )}
    </>
  )
}

function CheckSource({
  scope,
  account,
  messageId,
  intent,
  close,
  back,
  managed,
}: {
  scope: MailScope
  account: MailAccount
  messageId: string
  intent: Prepare
  close: () => void
  back: () => void
  managed: boolean
}) {
  const message = useMailMessage(scope, { accountId: account.id, id: messageId }, false, true)
  const peer = message.data && followUpPeer(message.data, account.address)

  const compatible = intent.mode === 'approval' && peer?.mine ? undefined : peer

  if (message.data && compatible)
    return (
      <Schedule
        scope={scope}
        message={message.data}
        address={account.address}
        {...compatible}
        close={close}
        back={back}
        intent={intent}
        managed={managed}
      />
    )

  return (
    <Modal
      open
      title={t('Choose follow-up email')}
      onClose={close}
      footer={
        <ModalFooter>
          <Button variant="secondary" onClick={back}>
            {t('Back')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        {message.isPending && <p role="status">{t('Loading…')}</p>}
        {message.isError && (
          <Button variant="secondary" onClick={() => void message.refetch()}>
            {t('Retry')}
          </Button>
        )}
        {message.isSuccess && (
          <p>
            {peer && !compatible
              ? t('Sent|mail')
              : t('Choose an email between you and one other person.')}
          </p>
        )}
      </ModalBody>
    </Modal>
  )
}
