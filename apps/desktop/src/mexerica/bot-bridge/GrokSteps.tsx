// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ExternalLink } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { connectorUrl } from './connectionState'
import { CONNECTOR_NAME } from './grokSetup'
import { CopyButton, Step } from './steps'

const GROK_URL = 'https://grok.com/connectors'

/** The steps in Grok, each with what to copy. The value is offered only right after connecting. */
export function ConnectSteps({ credential, legacy }: { credential?: string; legacy: boolean }) {
  const url = connectorUrl(window.api.apiUrlSync())

  const phrase = t('check my messages on Mexerica')

  return (
    <div className="space-y-3">
      <h2 className="text-[16px] font-semibold text-main">{t('How to connect')}</h2>
      <ol className="space-y-4 text-[13px] text-main">
        <Step n={1}>
          <p>{t('Open Grok and go to “Connect apps” → “Add a custom connector”.')}</p>
          <p>{t('Name it “{name}”.', { name: CONNECTOR_NAME })}</p>
          <div className="flex flex-wrap items-center gap-3">
            {window.api.mexericaOpenBotSetup && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  void window.api
                    .mexericaOpenBotSetup?.('grok')
                    .catch((error: unknown) => toast.apiError(t('Could not open Grok'), error))
                }
              >
                {t('Open Grok here')}
              </Button>
            )}
            <a
              href={GROK_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[13px] font-medium text-action-primary hover:underline"
            >
              {t('Open in browser')}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </div>
        </Step>
        <Step n={2}>
          <p>{t('Choose “Remote HTTPS” and paste the address of your Mexerica:')}</p>
          <CopyButton value={url} label={t('Copy address')} />
        </Step>
        <Step n={3}>
          {credential ? (
            <div className="space-y-1">
              <p>{t('Under Headers, type Authorization as the name and paste this value:')}</p>
              <CopyButton value={`Bearer ${credential}`} label={t('Copy value')} />
              <p className="text-[12px] text-tertiary">
                {t('It is shown only now. Paste it only in Grok, never in a chat.')}
              </p>
            </div>
          ) : (
            <p className="text-[12px] text-tertiary">
              {t(
                'The value was shown only when you connected. To get a new one, disconnect and connect again.',
              )}
            </p>
          )}
        </Step>
        {legacy && (
          <Step n={4}>
            <p>{t('Save. Send your message here, then tell Grok:')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="rounded-md bg-surface-muted px-2 py-1.5 text-[12px]">{phrase}</code>
              <CopyButton value={phrase} label={t('Copy phrase')} />
            </div>
            <p className="text-[12px] text-tertiary">
              {t(
                'The answer comes back to this chat. Each message waits up to 30 minutes for Grok.',
              )}
            </p>
          </Step>
        )}
      </ol>
    </div>
  )
}
