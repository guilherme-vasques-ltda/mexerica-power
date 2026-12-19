import clsx from 'clsx'
import { ExternalLink } from 'lucide-react'
import { useState } from 'react'

import { OTTO_KEY_PAGE } from '../../../shared/mexerica/otto'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import { useConnectOtto } from './use-otto'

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

/** The key form: the steps in Otto, the hidden field and Connect. */
export function ConnectForm({ teamId, first }: { teamId: string; first: boolean }) {
  const connect = useConnectOtto(teamId)
  const [key, setKey] = useState('')
  const [help, setHelp] = useState(first)

  return (
    <form
      className="space-y-3 rounded-xl border border-line-control/60 bg-surface-sheet px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault()
        connect.mutate(key, { onSuccess: () => setKey('') })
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
      <div className="flex flex-wrap gap-2">
        <input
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
      <a
        href={OTTO_KEY_PAGE}
        target="_blank"
        rel="noopener noreferrer"
        className="flex w-fit items-center gap-1.5 text-[12px] text-secondary hover:text-main hover:underline"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        {t('Open Otto')}
      </a>
      <p className="text-[12px] text-tertiary">
        {t('The key is kept encrypted on the server and never shown again in the app.')}
      </p>
    </form>
  )
}
