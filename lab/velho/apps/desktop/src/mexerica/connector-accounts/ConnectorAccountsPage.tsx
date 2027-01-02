import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { InlineRename } from '../../components/ui/inline-rename'
import { t } from '../../i18n'

import { SourceTag } from '../composio/SourceTag'
import { ConnectorSkills } from '../connectors/ConnectorSkills'

import { BotRow } from './BotRow'
import { BotVerbsTable } from './BotVerbs'
import { NewBotsSwitch } from './NewBotsSwitch'
import { useFocusBack } from './use-focus-back'

import type { CardSource } from '../composio/card-source'
import type { AccountView, OwnBot } from './types'
import type { ReactNode } from 'react'

/** The person's Bots, each with whether it may use this account and how far. */
export function AccountBots({
  account,
  bots,
}: {
  account: Pick<AccountView, 'name' | 'access'>
  bots: OwnBot[]
}) {
  const levels = bots.some((bot) => {
    const access = account.access?.(bot)

    return access?.allowed === true && (access.level?.choices.length ?? 0) > 1
  })
  const hasVerbs = bots.some((bot) => account.access?.(bot)?.verbs !== undefined)

  return (
    <div className="space-y-1.5">
      <h4 className="text-[12.5px] font-medium text-main">{t('Bots that can use this account')}</h4>
      {levels && (
        <p className="text-[12px] text-tertiary">
          {t(
            'Read only looks things up. Custom lets you pick the actions. Everything allows every action, new ones included.',
          )}
        </p>
      )}
      {bots.length === 0 ? (
        <p className="text-[12.5px] text-tertiary">{t('You have no Bots in this team yet.')}</p>
      ) : hasVerbs ? (
        <BotVerbsTable account={account} bots={bots} />
      ) : (
        <ul className="divide-y divide-line-control/45">
          {bots.map((bot) => (
            <BotRow key={bot.sessionId} bot={bot} account={account} />
          ))}
        </ul>
      )}
    </div>
  )
}

/** One account: its name (renamed in place), its state, its buttons, and the Bots it is allowed to. */
export function AccountCard({
  logo,
  account,
  bots,
}: {
  logo: ReactNode
  account: AccountView
  bots: OwnBot[]
}) {
  const [editing, setEditing] = useState(false)
  const { rename } = account

  return (
    <li className="space-y-3 rounded-xl border border-line-control/60 bg-surface-sheet px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {logo}
        <span className="min-w-[10rem] flex-1">
          <span className="flex min-w-0">
            <InlineRename
              value={account.name}
              {...(rename?.defaultName === undefined ? {} : { defaultName: rename.defaultName })}
              canEdit={rename !== undefined}
              editing={editing}
              onEditingChange={setEditing}
              maxLength={rename?.maxLength ?? 64}
              errorTitle={t('Could not rename connection')}
              ariaLabel={t('Connection name')}
              className="text-[14px] font-medium text-main"
              onSave={(label) => rename?.onSave(label) ?? Promise.resolve()}
            />
          </span>
          {account.detail && (
            <span className="block truncate text-[12px] text-secondary">{account.detail}</span>
          )}
          {account.detailNote && (
            <span className="block truncate text-[12px] text-tertiary">{account.detailNote}</span>
          )}
          {account.status.attention && (
            <span className="block break-words text-[12px] text-warning">
              {account.status.text}
            </span>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {account.actions}
          {rename && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-label={t('Rename {name}', { name: account.name })}
              onClick={() => setEditing(true)}
            >
              {t('Rename')}
            </Button>
          )}
          {account.disconnect && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={account.disconnect.disabled}
              aria-label={t('Disconnect {name}', { name: account.name })}
              onClick={account.disconnect.onClick}
            >
              {t('Disconnect')}
            </Button>
          )}
        </span>
      </div>
      {account.extra && <div className="border-t border-line-control/45 pt-3">{account.extra}</div>}
      {account.bots ? (
        <div className="border-t border-line-control/45 pt-3">{account.bots}</div>
      ) : account.access ? (
        <div className="space-y-3 border-t border-line-control/45 pt-3">
          <AccountBots account={account} bots={bots} />
          {account.newBots && <NewBotsSwitch name={account.name} newBots={account.newBots} />}
        </div>
      ) : (
        account.note && <p className="text-[12.5px] text-tertiary">{account.note}</p>
      )}
    </li>
  )
}

type SectionProps = {
  /** Names the section where a page has more than one. */
  title?: string
  smallLogo: ReactNode
  accounts: AccountView[]
  bots: OwnBot[]
  /** `secondary`: the page's main action is another one. */
  add?: { label?: string; disabled?: boolean; secondary?: boolean; onClick: () => void }
  /** What is asked before another account connects, in the place of the button. */
  adding?: ReactNode
  empty?: string
  footnote?: ReactNode
}

/** The person's accounts of one service, each a card, with connecting another on top. */
export function AccountsSection({
  title,
  smallLogo,
  accounts,
  bots,
  add,
  adding,
  empty,
  footnote,
}: SectionProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useFocusBack(Boolean(adding), button, heading)

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1 basis-80 space-y-0.5">
          <h3
            ref={heading}
            tabIndex={-1}
            className="text-[13px] font-medium text-main outline-none"
          >
            {title ?? t('Connected accounts')}
          </h3>
          {accounts.length > 0 && footnote && (
            <p className="text-[12px] text-tertiary">{footnote}</p>
          )}
        </div>
        {add && !adding && (
          <Button
            ref={button}
            type="button"
            size="sm"
            variant={accounts.length === 0 && !add.secondary ? 'primary' : 'secondary'}
            disabled={add.disabled}
            onClick={add.onClick}
          >
            {add.label ?? (accounts.length === 0 ? t('Connect') : t('Connect another account'))}
          </Button>
        )}
      </div>
      {adding}
      {accounts.length === 0 ? (
        !adding && empty && <p className="text-[12.5px] text-tertiary">{empty}</p>
      ) : (
        <ul className="space-y-3">
          {accounts.map((account) => (
            <AccountCard key={account.key} logo={smallLogo} account={account} bots={bots} />
          ))}
        </ul>
      )}
    </section>
  )
}

/** Every connector's page: the service, what is missing, its Skill and the person's accounts. */
export function ConnectorAccountsPage({
  logo,
  name,
  description,
  source = 'native',
  connector,
  notice,
  accounts,
  children,
  ...section
}: Omit<SectionProps, 'accounts'> & {
  logo: ReactNode
  name: string
  description?: string
  source?: CardSource
  /** The connector's own key, when a Skill of Mexerica may teach it. */
  connector?: string
  notice?: ReactNode
  /** Null hides the accounts, when the service cannot be connected here yet. */
  accounts: AccountView[] | null
  children?: ReactNode
}) {
  return (
    <div className="space-y-5 px-6 pb-8 pt-2 selectable">
      <div className="flex items-start gap-3">
        {logo}
        <div className="min-w-0 space-y-1">
          <h2 className="text-[18px] font-semibold text-main">{name}</h2>
          {source && (
            <p className="flex">
              <SourceTag source={source} />
            </p>
          )}
          {description && <p className="text-[13px] text-secondary">{description}</p>}
        </div>
      </div>
      {notice}
      <ConnectorSkills connector={connector} name={name} />
      {accounts && <AccountsSection accounts={accounts} {...section} />}
      {children}
    </div>
  )
}
