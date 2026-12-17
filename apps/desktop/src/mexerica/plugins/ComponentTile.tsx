// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { componentName, hasUpdate } from '../../../shared/mexerica/plugin-components'
import { t } from '../../i18n'

import { PluginTile } from './PluginTile'
import { PluginLogo } from './ProviderMark'
import { problemText } from './use-plugin-components'

import type {
  ComponentAction,
  ComponentId,
  ComponentStatus,
} from '../../../shared/mexerica/plugin-components'

const LINES: Record<ComponentId, () => string> = {
  'whatsapp-bridge': () => t('Your Bot reads and answers its own WhatsApp number.'),
}

const ABOUT: Record<ComponentId, () => string> = {
  'whatsapp-bridge': () =>
    t(
      'Links the Bot’s number as a connected device, like WhatsApp Web. It is not an official integration: use a number only for the Bot. The program is downloaded to this computer, and the session stays here.',
    ),
}

const BUSY: Record<NonNullable<ComponentStatus['busy']>, () => string> = {
  check: () => t('Checking…'),
  install: () => t('Installing…'),
  update: () => t('Updating…'),
  rollback: () => t('Going back…'),
  uninstall: () => t('Removing…'),
}

const version = (value: string) => `v${value}`

function versionText(status: ComponentStatus): string {
  if (status.installed && hasUpdate(status) && status.latest)
    return `${version(status.installed)} → ${version(status.latest)}`
  if (status.installed) return version(status.installed)

  return status.latest ? version(status.latest) : t('Not installed')
}

function MainAction({
  status,
  onAction,
}: {
  status: ComponentStatus
  onAction: (action: ComponentAction) => void
}) {
  if (status.busy) return <span className="plugin-tile-busy">{BUSY[status.busy]()}</span>
  if (!status.installed)
    return (
      <button className="plugin-button primary" onClick={() => onAction('install')}>
        {t('Install')}
      </button>
    )
  if (hasUpdate(status))
    return (
      <button className="plugin-button primary" onClick={() => onAction('update')}>
        {t('Update')}
      </button>
    )

  return null
}

export function ComponentTile({
  status,
  onAction,
  onOpen,
}: {
  status: ComponentStatus
  onAction: (action: ComponentAction) => void
  onOpen: () => void
}) {
  return (
    <PluginTile
      logo={<PluginLogo id="whatsapp" />}
      name={componentName(status.id)}
      description={LINES[status.id]()}
      meta={versionText(status)}
      action={<MainAction status={status} onAction={onAction} />}
      onOpen={onOpen}
    />
  )
}

/** The panel of one component: what it does, its version, and every action it allows. */
export function ComponentDetail({
  status,
  onAction,
}: {
  status: ComponentStatus
  onAction: (action: ComponentAction) => void
}) {
  const idle = !status.busy
  const [confirming, setConfirming] = useState(false)

  if (confirming)
    return (
      <div className="flex flex-col gap-4 px-6 pt-2 pb-6">
        <p className="text-sm">
          {t(
            'Remove WhatsApp from this computer? The Bot’s number stays linked and works again when you install it.',
          )}
        </p>
        <div className="flex justify-end gap-2">
          <button className="plugin-button" onClick={() => setConfirming(false)}>
            {t('Cancel')}
          </button>
          <button
            className="plugin-button primary"
            onClick={() => {
              setConfirming(false)
              onAction('uninstall')
            }}
          >
            {t('Uninstall')}
          </button>
        </div>
      </div>
    )

  return (
    <div className="flex flex-col gap-4 px-6 pt-2 pb-6">
      <div className="flex items-center gap-4">
        <PluginLogo id="whatsapp" size="lg" />
        <div>
          <p className="font-semibold">{componentName(status.id)}</p>
          <p className="text-sm text-secondary">{versionText(status)}</p>
        </div>
      </div>
      <p className="text-sm">{ABOUT[status.id]()}</p>
      {status.problem && <p className="plugin-notice">{problemText[status.problem]()}</p>}
      {status.installed && status.previous && (
        <p className="text-xs text-secondary">
          {t('The version before ({version}) is kept on this computer to go back to.', {
            version: version(status.previous),
          })}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {status.busy && <span className="plugin-tile-busy">{BUSY[status.busy]()}</span>}
        {idle && status.installed && status.previous && (
          <button className="plugin-button" onClick={() => onAction('rollback')}>
            {t('Go back to {version}', { version: version(status.previous) })}
          </button>
        )}
        {idle && status.installed && (
          <button className="plugin-button" onClick={() => setConfirming(true)}>
            {t('Uninstall')}
          </button>
        )}
        {idle && <MainAction status={status} onAction={onAction} />}
      </div>
    </div>
  )
}
