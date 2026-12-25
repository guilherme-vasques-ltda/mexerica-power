// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Loader2 } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { SSH_TARGET } from '../../lib/sshTarget'
import { ModalBody, ModalFooter } from '../../mexerica/dialog/ModalLayout'

import { LiveDot } from './BoxParts'
import { installAndJoinCommand, joinCommand } from './joinCommand'
import { SshHostField } from './SshHostField'
import { useSshJoin } from './useSshJoin'

import type { BoxJoin } from './joinCommand'

/**
 * Makes a Linux or macOS machine one of your computers: Desktop connects to it with your own ssh,
 * or you run the command on it yourself.
 */
export function JoinDialog({ join, onClose }: { join: BoxJoin; onClose: () => void }) {
  const [host, setHost] = useState('')
  const [cliProvisioned, setCliProvisioned] = useState(false)
  const ssh = useSshJoin()
  const busy = ssh.phase === 'connecting' || ssh.phase === 'waiting'
  const target = host.trim()
  const installer = installAndJoinCommand(join.token, join.apiUrl, join.cliInstallUrl)
  // Without a published installer, only a computer that already has the CLI can join.
  const ready = Boolean(installer) || cliProvisioned
  const connect = () => {
    if (ready && !busy && SSH_TARGET.test(target)) void ssh.connect(target)
  }
  const command = installer ?? (cliProvisioned ? joinCommand(join) : null)
  const online = ssh.phase === 'online'

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Your own computer')}
      description={t('Desktop connects to it with your own SSH, or you run one command on it.')}
      width={560}
      footer={
        <ModalFooter>
          {online ? (
            <Button size="sm" onClick={onClose}>
              {t('Done')}
            </Button>
          ) : (
            <>
              <Button size="sm" variant="ghost" onClick={onClose}>
                {t('Close')}
              </Button>
              {command && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(command)
                      .then(() => toast.success(t('Copied')))
                  }
                >
                  {t('Copy')}
                </Button>
              )}
            </>
          )}
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-5">
        <section className="space-y-2">
          <p className="text-secondary">
            {installer
              ? t(
                  'Connecting installs the Mexerica CLI there and adds the computer to your account.',
                )
              : t(
                  'SSH only works if the Mexerica CLI is already installed on the remote computer.',
                )}
          </p>
          {!installer && (
            <label className="flex items-center gap-2 text-secondary">
              <Checkbox
                checked={cliProvisioned}
                disabled={busy}
                onCheckedChange={setCliProvisioned}
              />
              {t('The Mexerica CLI is already provisioned on this computer.')}
            </label>
          )}
          <div className="flex gap-2">
            <SshHostField value={host} onChange={setHost} onSubmit={connect} disabled={busy} />
            <Button
              className="h-9"
              variant={online ? 'secondary' : 'primary'}
              disabled={!ready || busy || !SSH_TARGET.test(target)}
              onClick={connect}
            >
              {busy ? t('Connecting…') : t('Connect')}
            </Button>
          </div>
          <p className="text-[12px] leading-4 text-tertiary">
            {t(
              'Uses your SSH config, keys and ssh-agent on this computer. Nuphos never sees them.',
            )}
          </p>
          {ssh.output && (
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-line-control bg-main p-3 font-mono text-[12px] text-secondary">
              {ssh.output}
            </pre>
          )}
          {ssh.phase === 'waiting' && (
            <p role="status" className="flex items-center gap-2 text-[12px] text-secondary">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t('Waiting for {host} to come online…', { host: target })}
            </p>
          )}
          {ssh.phase === 'online' && (
            <p role="status" className="flex items-center gap-2 text-[12px] text-main">
              <LiveDot />
              {t('{name} is online and listed under Computers.', { name: ssh.computer ?? target })}
            </p>
          )}
        </section>
        {!online && (
          <section className="space-y-2 border-t border-line-control pt-4">
            {command ? (
              <>
                <p className="text-secondary">
                  {installer
                    ? t(
                        'Or run this on the computer. It installs the Mexerica CLI, works once and expires in an hour.',
                      )
                    : t('Or run this on the computer. The code works once and expires in an hour.')}
                </p>
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-line-control bg-main p-3 font-mono text-[12px] text-main">
                  {command}
                </pre>
              </>
            ) : (
              <p className="text-secondary">{t('Installation by command is not yet available.')}</p>
            )}
          </section>
        )}
      </ModalBody>
    </Modal>
  )
}
