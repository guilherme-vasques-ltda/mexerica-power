// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Mail } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { AccountsPage, TurnOffEmail } from './AccountsPage'
import { answersFor } from './answers'
import { mailClient } from './client'
import { Composer } from './Composer'
import { ConnectAccountForm } from './ConnectAccountForm'
import { DraftList } from './DraftList'
import { describeMailError, mailError, mailErrorCode } from './errors'
import { MailNav, MailPlaceSelect } from './MailNav'
import { MessageList } from './MessageList'
import { messageKey } from './model'
import { ListSkeleton } from './parts'
import {
  isGmail,
  mailKeys,
  useMailAccounts,
  useMailDrafts,
  useMailFolders,
  useMailState,
} from './queries'
import { Reader } from './Reader'
import { forgetRefusals, refusalOf, useRefusals } from './refusals'
import { RefusedAccount } from './RefusedAccount'
import { useCompactFolders } from './use-compact-folders'
import { useMailActions } from './use-mail-actions'

import type { MailAccount, MessageAction } from '../../../shared/mexerica/mail-contract'
import type { MailScope } from './client'
import type { Place } from './MailNav'
import type { OpenMessage } from './Reader'
import type { ComposerStart } from './use-draft'
import type { ActionBatch } from './use-mail-actions'

export function Mailbox({ scope, onAccounts }: { scope: MailScope; onAccounts?: boolean }) {
  const accounts = useMailAccounts(scope)
  const [screen, setScreen] = useState<'mail' | 'accounts' | 'connect'>(
    onAccounts ? 'accounts' : 'mail',
  )

  const [openedAt] = useState(Date.now)
  // Nothing kept from Gmail shows until the server, asked since this opening, says it is linked.
  const unchecked = accounts.data?.some(isGmail) && accounts.dataUpdatedAt < openedAt

  useEffect(() => () => forgetRefusals(scope), [scope])

  if (accounts.isPending || (unchecked && !accounts.isError)) return <ListSkeleton />
  if (!accounts.data || unchecked)
    return (
      <div className="flex flex-col items-start gap-2 p-6" role="status">
        <p className="text-secondary">{describeMailError(mailErrorCode(accounts.error))}</p>
        <Button size="sm" variant="secondary" onClick={() => void accounts.refetch()}>
          {t('Try again')}
        </Button>
      </div>
    )
  if (!accounts.data.length || screen === 'connect') {
    const first = !accounts.data.length

    return (
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-8">
        <section className="mx-auto max-w-md space-y-6">
          <header className="space-y-2">
            <h1 className="text-[22px] font-semibold text-primary">
              {first ? t('Connect your email') : t('Add account')}
            </h1>
            <p className="text-secondary">
              {t('Connect an account to read and send email from Mexerica.')}
            </p>
          </header>
          <ConnectAccountForm
            scope={scope}
            onConnected={() => setScreen('mail')}
            onCancel={first ? undefined : () => setScreen('accounts')}
          />
          {first && <TurnOffEmail scope={scope} />}
        </section>
      </div>
    )
  }
  if (screen === 'accounts')
    return (
      <AccountsPage
        scope={scope}
        accounts={accounts.data}
        onBack={() => setScreen('mail')}
        onAdd={() => setScreen('connect')}
      />
    )

  return <Reading scope={scope} accounts={accounts.data} onManage={() => setScreen('accounts')} />
}

/** Where the page is: the chosen place while it exists, else the merged inbox or the only one. */
function placeFor(chosen: Place | null, accounts: MailAccount[]): Place {
  const several = accounts.length > 1

  if (chosen?.kind === 'drafts') return chosen
  if (chosen?.kind === 'all' && several) return chosen
  if (chosen?.kind === 'folder' && accounts.some((account) => account.id === chosen.accountId))
    return chosen

  return several ? { kind: 'all' } : { kind: 'folder', accountId: accounts[0].id, folder: null }
}

type Writing = ComposerStart & { key: string }

function Reading({
  scope,
  accounts,
  onManage,
}: {
  scope: MailScope
  accounts: MailAccount[]
  onManage: () => void
}) {
  const [chosen, setChosen] = useState<Place | null>(null)
  const [open, setOpen] = useState<OpenMessage | null>(null)
  const [writing, setWriting] = useState<Writing | null>(null)
  const saving = useRef<Promise<unknown>>(Promise.resolve())
  const onFlush = useCallback((next: Promise<unknown>) => {
    saving.current = next
  }, [])
  const actions = useMailActions(scope)
  const drafts = useMailDrafts(scope)
  const state = useMailState(scope)
  const place = placeFor(chosen, accounts)
  const [compact, toggleCompact] = useCompactFolders()
  const accountId = place.kind === 'folder' ? place.accountId : undefined
  const account = accounts.find((item) => item.id === accountId)
  const refused = useRefusals(scope)
  const refusal = account && refusalOf(account, refused)

  // A refused account has no folder to stand in, and staying in one would close what is being written.
  if (refusal && place.kind === 'folder' && place.folder !== null)
    setChosen({ kind: 'folder', accountId: place.accountId, folder: null })
  const readable = accounts.filter((item) => !refusalOf(item, refused))
  // A message of an account since unlinked, refused or removed closes by itself.
  const shown = open && readable.some((item) => item.id === open.accountId) ? open : null
  const folders = useMailFolders(scope, refusal ? undefined : account)
  const inbox = folders.data?.find((folder) => folder.role === 'inbox')?.path ?? 'INBOX'
  const folder = place.kind === 'folder' ? (place.folder ?? inbox) : undefined
  const role = folders.data?.find((item) => item.path === folder)?.role
  const compose = (start: ComposerStart) => setWriting({ ...start, key: crypto.randomUUID() })
  const write = () => compose({ accountId: accountId ?? open?.accountId ?? accounts[0].id })
  const go = (next: Place) => {
    setChosen(next)
    setOpen(null)
    setWriting(null)
  }
  const openDraft = async (draftId: string) => {
    if (writing?.draft?.id === draftId) return
    setWriting(null)
    try {
      // The composer just closed may still be saving; read what it left.
      await new Promise((resolve) => setTimeout(resolve, 0))
      await saving.current
      const fresh = await queryClient.query({
        queryKey: mailKeys.drafts(scope),
        queryFn: () => mailClient(scope).drafts(),
        staleTime: 0,
      })
      const draft = fresh.find((item) => item.id === draftId)

      if (draft) compose({ accountId: draft.accountId, draft })
    } catch (error) {
      mailError(t("Couldn't open the draft"), error)
    }
  }
  const act = async (batches: ActionBatch[], action: MessageAction) => {
    const done = await actions.act(batches, action)
    const moved = action === 'archive' || action === 'trash'
    const affected = batches.some(
      (batch) => batch.accountId === open?.accountId && batch.messageIds.includes(open.id),
    )

    if (done && moved && affected) setOpen(null)

    return done
  }
  const offered = state.data?.mail.features ?? []
  const answers = answersFor(accounts, offered.includes('forward'), compose)
  const detail = Boolean(writing ?? shown)

  return (
    <div className="@container/mail flex min-h-0 flex-1">
      <MailNav
        accounts={accounts}
        place={place}
        folders={folders.data ?? []}
        draftCount={drafts.data?.length ?? 0}
        writing={Boolean(writing)}
        compact={compact}
        onToggleCompact={toggleCompact}
        onPlace={go}
        onWrite={write}
        onManage={onManage}
      />
      <div
        className={`min-h-0 min-w-0 flex-1 flex-col @5xl/mail:flex @5xl/mail:w-[22rem] @5xl/mail:flex-none ${detail ? 'hidden' : 'flex'}`}
      >
        <MailPlaceSelect
          accounts={accounts}
          place={place}
          folders={folders.data ?? []}
          compact={compact}
          onToggleCompact={toggleCompact}
          onPlace={go}
          onWrite={write}
          onManage={onManage}
        />
        {place.kind === 'drafts' ? (
          <DraftList
            scope={scope}
            openId={writing?.draft?.id}
            onOpen={(id) => void openDraft(id)}
          />
        ) : account && refusal ? (
          <RefusedAccount scope={scope} account={account} code={refusal} />
        ) : (
          <MessageList
            key={JSON.stringify(place)}
            scope={scope}
            place={
              place.kind === 'all'
                ? { all: readable }
                : {
                    accountId: place.accountId,
                    folder: folder ?? inbox,
                    gmail: isGmail(account),
                  }
            }
            accounts={accounts}
            showRecipients={role === 'sent' || role === 'drafts'}
            searchFilters={offered.includes('search')}
            openKey={shown ? messageKey(shown) : null}
            busy={actions.busy}
            notices={
              place.kind === 'all' &&
              accounts.map((item) => {
                const code = refusalOf(item, refused)

                return (
                  code && (
                    <RefusedAccount key={item.id} scope={scope} account={item} code={code} named />
                  )
                )
              })
            }
            onOpen={(message) => {
              setWriting(null)
              setOpen({ accountId: message.accountId, id: message.id, images: false })
            }}
            onAct={act}
          />
        )}
      </div>
      <div
        className={`min-h-0 min-w-0 flex-1 flex-col border-s border-line-control/60 bg-surface-sheet @5xl/mail:flex ${detail ? 'flex' : 'hidden'}`}
      >
        {writing ? (
          <Composer
            key={writing.key}
            scope={scope}
            accounts={accounts}
            refusalFor={(id) => {
              const from = accounts.find((item) => item.id === id)

              return from && refusalOf(from, refused)
            }}
            start={writing}
            onClose={() => setWriting(null)}
            onFlush={onFlush}
          />
        ) : shown ? (
          <Reader
            key={messageKey(shown)}
            scope={scope}
            open={shown}
            accounts={accounts}
            busy={actions.busy}
            onBack={() => setOpen(null)}
            answers={answers}
            onAct={(action) =>
              void act([{ accountId: shown.accountId, messageIds: [shown.id] }], action)
            }
            onShowImages={() => setOpen({ ...shown, images: true })}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <Mail className="h-9 w-9 text-tertiary" strokeWidth={1.5} aria-hidden />
            <p className="text-secondary">{t('Select a message to read it.')}</p>
          </div>
        )}
      </div>
    </div>
  )
}
