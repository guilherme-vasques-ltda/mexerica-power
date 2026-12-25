// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Terminal } from 'lucide-react'
import { useState } from 'react'

import { componentName, hasUpdate } from '../../../shared/mexerica/plugin-components'
import { t } from '../../i18n'
import { CopyButton } from '../bot-bridge/steps'

import { PluginMark, PluginTile } from './PluginTile'
import { PluginLogo } from './ProviderMark'
import { problemText } from './use-plugin-components'

import type {
  ComponentAction,
  ComponentId,
  ComponentStatus,
} from '../../../shared/mexerica/plugin-components'

const LINES: Record<ComponentId, () => string> = {
  'whatsapp-bridge': () => t('Your Bot reads and answers its own WhatsApp number.'),
  wacli: () => t('WhatsApp in the terminal, for you to use yourself.'),
}

const ABOUT: Record<ComponentId, () => string> = {
  'whatsapp-bridge': () =>
    t(
      'Links the Bot’s number as a connected device, like WhatsApp Web. It is not an official integration: use a number only for the Bot. The program is downloaded to this computer, and the session stays here.',
    ),
  wacli: () =>
    t(
      'Downloads the official wacli program to this computer. You link your phone and run it yourself. It is separate from your Bot’s WhatsApp and is not an official WhatsApp product.',
    ),
}

const REMOVE: Record<ComponentId, () => string> = {
  'whatsapp-bridge': () =>
    t(
      'Remove WhatsApp from this computer? The Bot’s number stays linked and works again when you install it.',
    ),
  wacli: () => t('Remove wacli from this computer? Its session and messages stay.'),
}

function Logo({ id, size }: { id: ComponentId; size?: 'lg' }) {
  if (id === 'whatsapp-bridge') return <PluginLogo id="whatsapp" size={size} />

  return (
    <span className="plugin-logo" data-kind="tool" data-size={size ?? 'md'} aria-hidden="true">
      <Terminal size={size ? 28 : 20} />
    </span>
  )
}

/** How the person links their phone, typed in a terminal; PowerShell needs `&` before a quoted path. */
const linkCommand = (program: string) => `${program.endsWith('.exe') ? '& ' : ''}"${program}" auth`

/** Says what a linked phone opens to the Bots here and, once installed, how to link it. */
function LinkPhone({ status }: { status: ComponentStatus }) {
  const command = status.installed && status.program ? linkCommand(status.program) : undefined

  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        {t(
          'Mexerica does not connect it to any Bot. Once you link your phone, though, a Bot that runs on this computer can read your messages and send in your name.',
        )}
      </p>
      {command && (
        <>
          <p>{t('To link your phone, run this in a terminal:')}</p>
          <div className="flex items-center gap-3 rounded-lg border border-line-control px-3 py-2">
            <code dir="ltr" className="min-w-0 flex-1 font-mono text-xs break-all select-all">
              {command}
            </code>
            <CopyButton value={command} label={t('Copy')} />
          </div>
        </>
      )}
    </div>
  )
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
  catalog = false,
}: {
  status: ComponentStatus
  onAction: (action: ComponentAction) => void
  onOpen: () => void
  /** In the whole catalog an installed one is only marked; updating it stays where it was. */
  catalog?: boolean
}) {
  return (
    <PluginTile
      logo={<Logo id={status.id} />}
      name={componentName(status.id)}
      description={LINES[status.id]()}
      meta={versionText(status)}
      action={
        catalog && status.installed && !status.busy ? (
          <PluginMark label={t('Installed')} onClick={onOpen} />
        ) : (
          <MainAction status={status} onAction={onAction} />
        )
      }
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
        <p className="text-sm">{REMOVE[status.id]()}</p>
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
        <Logo id={status.id} size="lg" />
        <div>
          <p className="font-semibold">{componentName(status.id)}</p>
          <p className="text-sm text-secondary">{versionText(status)}</p>
        </div>
      </div>
      <p className="text-sm">{ABOUT[status.id]()}</p>
      {status.id === 'wacli' && <LinkPhone status={status} />}
      {status.problem && (
        <p className="plugin-notice">{problemText[status.problem](status.program)}</p>
      )}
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
