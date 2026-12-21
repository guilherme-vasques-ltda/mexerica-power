import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { statusText, useCapy, useCapyPages } from './personal-capy-queries'
import { PageActions, QueryState } from './PersonalCapyStates'

import type { Captain, History, Scope } from './personal-capy-queries'

export function CapyHistory({
  scope,
  captain,
  revision,
}: {
  scope: Scope
  captain: Captain
  revision: string
}) {
  const pages = useCapyPages()
  const history = useCapy<History>(scope, {
    kind: 'capy-history',
    revision,
    captain: captain.id,
    after: pages.cursor,
  })

  return (
    <div className="space-y-3 px-5 pb-5 text-[13px]">
      <p className="text-secondary">
        Capy · {t('Read only')} ·{' '}
        {statusText(history.isSuccess ? history.data.captain.status : captain.status)}
      </p>
      <p className="text-secondary">{t('Continue in Capy to send messages.')}</p>
      <OpenCapy />
      {!history.isSuccess ? (
        <QueryState query={history} />
      ) : (
        <>
          <p className="text-secondary">{t('Older history is shown first.')}</p>
          {history.data.items.length === 0 && (
            <p className="text-secondary">{t('No messages to show on this page.')}</p>
          )}
          <ol className="space-y-3">
            {history.data.items.map((message) => (
              <li
                key={message.id}
                className={
                  message.source === 'user'
                    ? 'user-message-bubble ms-auto w-fit max-w-full px-3 py-2'
                    : 'py-2'
                }
              >
                <div dir="auto" className="text-[12px] font-medium text-secondary">
                  {message.source === 'assistant' ? captain.name : message.author || t('Unknown')}
                </div>
                <p dir="auto" className="selectable whitespace-pre-wrap wrap-anywhere text-main">
                  {message.text}
                </p>
              </li>
            ))}
          </ol>
          <PageActions pages={pages} next={history.data.cursor} />
        </>
      )}
    </div>
  )
}

export function OpenCapy() {
  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={() =>
        void window.api
          .appOpenExternal('https://capy.ai')
          .catch(() => toast.error(t('Failed to open link')))
      }
    >
      {t('Open {name}', { name: 'Capy' })}
    </Button>
  )
}
