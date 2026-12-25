import clsx from 'clsx'
import { ExternalLink } from 'lucide-react'
import { useRef, useState } from 'react'

import { OTTO_KEY_PAGE } from '../../../shared/mexerica/otto'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import { NewAccountBots } from '../composio/NewAccountBots'
import { useFocusBack } from '../connector-accounts/use-focus-back'

import { useConnectOtto } from './use-otto'

import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'
import type { OwnBot } from '../connector-accounts/types'

function KeyHelp() {
  return (
    <ol className="list-decimal space-y-1 pl-5 text-[12.5px] text-secondary">
      <li>{t('Open otto.doti.gg and sign in to your account.')}</li>
      <li>{t('Go to Settings → MCP and create a new key.')}</li>
      <li>{t('Tick read, drafts and publishing, so your Bots can write and schedule.')}</li>
      <li>
        {t('Copy the key (it starts with otk_) and paste it below. It is shown only once in Otto.')}
      </li>
    </ol>
  )
}

/** The key form: the steps in Otto, the hidden field and Connect, which asks who will use it. */
export function ConnectForm({
  teamId,
  first,
  bots,
}: {
  teamId: string
  first: boolean
  /** Absent on a server that does not take the choice. */
  bots?: OwnBot[]
}) {
  const connect = useConnectOtto(teamId)
  const [key, setKey] = useState('')
  const [help, setHelp] = useState(first)
  const [asking, setAsking] = useState(false)
  const send = (choice?: BotAccessChoice) =>
    connect.mutate(
      { key, ...(choice && { bots: choice }) },
      {
        onSuccess: () => {
          setKey('')
          setAsking(false)
        },
      },
    )
  const field = useRef<HTMLInputElement>(null)

  useFocusBack(asking, field)

  if (asking && bots) {
    return (
      <NewAccountBots
        teamId={teamId}
        name="Otto"
        bots={bots}
        busy={connect.isPending}
        onConfirm={send}
        onCancel={() => setAsking(false)}
      />
    )
  }

  return (
    <form
      className="space-y-3 rounded-xl border border-line-control/60 bg-surface-sheet px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (bots) setAsking(true)
        else send()
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-main">
          {first ? t('Connect your Otto account') : t('Connect another account')}
        </p>
        <button
          type="button"
          className="text-[12.5px] text-secondary underline-offset-2 hover:text-main hover:underline"
          aria-expanded={help}
          onClick={() => setHelp(!help)}
        >
          {t('How to get the key')}
        </button>
      </div>
      {help && <KeyHelp />}
      <a
        href={OTTO_KEY_PAGE}
        target="_blank"
        rel="noopener noreferrer"
        className="flex w-fit items-center gap-1.5 text-[12px] text-secondary hover:text-main hover:underline"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        {t('Open Otto')}
      </a>
      <div className="flex flex-wrap gap-2">
        <input
          ref={field}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          aria-label={t('Otto key')}
          placeholder={t('Paste your Otto key')}
          onChange={(event) => setKey(event.target.value)}
          className={clsx(inputClasses, 'min-w-[14rem] flex-1 font-mono')}
        />
        <Button type="submit" size="sm" disabled={key.trim().length < 16 || connect.isPending}>
          {connect.isPending ? t('Checking…') : t('Connect')}
        </Button>
      </div>
      <p className="text-[12px] text-tertiary">
        {t('The key is kept encrypted on the server and never shown again in the app.')}
      </p>
    </form>
  )
}
