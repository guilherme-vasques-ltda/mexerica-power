// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Gmail and Outlook need no password here: they use a connection the person already made in Connectors.
import { useEffect } from 'react'

import { openInApp } from '../../app/workspace/openInApp'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'

import { describeMailError, mailErrorCode } from './errors'
import { usePluginChoices } from './queries'

import type { MailScope, PluginProvider } from './client'

const TEXT: Record<PluginProvider, { none: () => string; how: () => string }> = {
  gmail: {
    none: () => t('Connect a Gmail account in Connectors first.'),
    how: () =>
      t('Mexerica uses the Gmail connection you made in Connectors. No password is needed.'),
  },
  outlook: {
    none: () => t('Connect an Outlook account in Connectors first.'),
    how: () =>
      t('Mexerica uses the Outlook connection you made in Connectors. No password is needed.'),
  },
}

export function OpenConnectors({ teamId }: { teamId: string }) {
  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={() =>
        openInApp(
          pageLocationForNavigation(emptyNavigation({ kind: 'team', teamId }, 'team.integrations'))
            .href,
        )
      }
    >
      {t('Open connectors')}
    </Button>
  )
}

export function PluginFields({
  scope,
  provider,
  value,
  onChange,
}: {
  scope: MailScope
  provider: PluginProvider
  value: string
  onChange: (address: string) => void
}) {
  const choices = usePluginChoices(scope, provider)
  const addresses = choices.data
  const first = addresses?.[0] ?? ''

  useEffect(() => {
    if (first && !value) onChange(first)
  }, [first, value, onChange])

  if (choices.isPending)
    return (
      <p className="text-[12px] text-tertiary" role="status">
        {t('Loading…')}
      </p>
    )
  if (!addresses)
    return (
      <div className="flex flex-col items-start gap-2" role="status">
        <p className="text-secondary">{describeMailError(mailErrorCode(choices.error))}</p>
        <Button size="sm" variant="secondary" onClick={() => void choices.refetch()}>
          {t('Try again')}
        </Button>
      </div>
    )
  if (!addresses.length)
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-secondary">{TEXT[provider].none()}</p>
        <OpenConnectors teamId={scope.teamId} />
      </div>
    )

  return (
    <div className="flex flex-col items-start gap-1.5">
      <span className="text-[12px] font-medium text-secondary">{t('Email address')}</span>
      <AppSelect
        ariaLabel={t('Email address')}
        className="w-full"
        triggerClassName="w-full"
        value={value || first}
        options={addresses.map((address) => ({ value: address, label: address }))}
        onValueChange={onChange}
      />
      <p className="text-[12px] text-tertiary">{TEXT[provider].how()}</p>
    </div>
  )
}
