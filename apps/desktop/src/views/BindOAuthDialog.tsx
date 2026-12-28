// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ExternalLink as ExternalLinkIcon, LoaderCircle as LoaderCircleIcon } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../components/Modal'
import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { UiIcon } from '../components/ui/ui-icon'
import { t } from '../i18n'
import { shareFromAllowList } from '../lib/bindingShare'

import { BindShareField } from './bind-account/share-field'
import { Fill } from './bind-account/shared'
import { useOAuthAttempt } from './useOAuthAttempt'
import { useResetOnKey } from './useResetOnKey'

import type { BindingShare } from '../lib/bindingShare'
import type { ReactNode } from 'react'

export type BindOAuthDialogProps = {
  open: boolean
  teamId: string
  onClose: () => void
  onBound: () => void
}

type Provider = {
  name: string
  /** Who the browser opens, when that is not the product itself (Jira opens Atlassian). */
  accountName?: string
  icon: ReactNode
  description: string
  fallback?: string
  start: (teamId: string, share?: BindingShare) => Promise<unknown>
  cancel: (teamId: string) => Promise<unknown>
}

type Phase = 'idle' | 'waiting'

/** Connects a service through its own OAuth page, opened in the browser. */
export function BindOAuthDialog({
  open,
  teamId,
  onClose,
  onBound,
  name,
  accountName = name,
  icon,
  description,
  fallback,
  start,
  cancel,
}: BindOAuthDialogProps & Provider) {
  const [shareList, setShareList] = useState<string[] | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const begin = useOAuthAttempt(open, teamId, cancel)

  useResetOnKey(open ? teamId : '', () => {
    if (open) setShareList(null)
    if (open) setPhase('idle')
  })

  function close() {
    onClose()
  }

  async function startInstall() {
    const finish = begin()

    setPhase('waiting')
    try {
      await start(teamId, shareList ? shareFromAllowList(shareList) : undefined)
      if (!finish()) return
      setPhase('idle')
      onBound()
      onClose()
    } catch (e) {
      if (!finish()) return
      setPhase('idle')
      toast.apiError(t('Could not connect {name}', { name }), e, { fallback })
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('Connect {name}', { name })}
      description={description}
      width={460}
    >
      <div className="px-5 py-5 selectable">
        {phase === 'idle' && (
          <div className="flex flex-col items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-surface-sunken flex items-center justify-center">
              {icon}
            </div>
            <div className="text-[12.5px] text-secondary leading-relaxed text-center max-w-[400px]">
              {t(
                "Click below to open {name} in your browser. Approve the OAuth request and you'll be redirected back automatically.",
                { name: accountName },
              )}
            </div>
          </div>
        )}

        {phase !== 'waiting' && (
          <BindShareField teamId={teamId} value={shareList} onChange={setShareList} />
        )}

        {phase === 'waiting' && (
          <div className="flex flex-col items-center gap-4 py-3">
            <UiIcon
              size={20}
              icon={LoaderCircleIcon}
              className="w-5 h-5 text-primary animate-spin"
            />
            <div className="text-[12.5px] text-secondary text-center">
              {t('Waiting for {name}… complete the authorization in your browser.', {
                name,
              })}
            </div>
            <div className="text-[11px] text-tertiary text-center max-w-[380px]">
              <Fill
                text={t(
                  'If nothing happens, make sure your browser allowed the popup and that your OS routes {scheme} URLs to this app.',
                )}
                scheme={<span className="font-mono">mexerica://</span>}
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-line-control bg-surface-sunken/60">
        <button
          onClick={close}
          className="h-8 px-3 rounded-md text-[12.5px] text-secondary hover:text-main hover:bg-state-hover"
        >
          {phase === 'waiting' ? t('Cancel') : t('Close')}
        </button>
        {phase !== 'waiting' && (
          <Button size="sm" onClick={() => void startInstall()}>
            <UiIcon size={16} icon={ExternalLinkIcon} className="w-4 h-4" />
            {t('Authorize {name}', { name })}
          </Button>
        )}
      </div>
    </Modal>
  )
}
