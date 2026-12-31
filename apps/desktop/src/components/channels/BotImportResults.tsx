// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'
import { importFileCheck } from '../../mexerica/bot-migration/file-check'
import { Accounts } from '../../mexerica/bot-migration/LocalReview'
import { migrationText } from '../../mexerica/bot-migration/texts'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'

import { SetupReview } from './BotImportSetupReview'

import type { BotImportPreview } from '../../api/bot-import-types'

import type { ModelChoice } from '../../mexerica/bot-migration/useMigrationModels'
type Props = {
  modelForBot: ModelChoice
  preview: BotImportPreview
  items: BotImportPreview['items']
  connections: string[]
  results: boolean
  uncertain: boolean
  busy: boolean
  onRefresh: () => void
  onOpen: (id: string) => void
}

function stateLabel(state: BotImportPreview['items'][number]['state']) {
  if (state === 'pending') return t('Pending')

  return state === 'applied' ? t('Created') : t('Needs attention')
}

export function BotImportResults({
  preview,
  modelForBot,
  items,
  connections,
  busy,
  results,
  uncertain,
  onRefresh,
  onOpen,
}: Props) {
  const { bots, chats } = preview.manifest

  return (
    <>
      <section className="space-y-1" role="status">
        <h3 className="font-semibold">
          {results ? t('Import results') : t('Review before importing')}
        </h3>
        <p className="text-secondary">
          {t('Routines')} · {t('They arrive turned off. You choose which ones to turn on.')}
        </p>
        {results && (
          <p className="text-xs text-secondary">
            {t(
              'Previously completed items are kept. Retry finishes incomplete items; creating another copy is a separate choice.',
            )}
          </p>
        )}
      </section>
      {(preview.running || uncertain) && (
        <div className="flex flex-wrap items-center gap-2">
          {preview.running && (
            <p className="text-secondary">
              {t('Import is still running. Refresh to see the latest results.')}
            </p>
          )}
          <Button variant="secondary" size="sm" disabled={busy} onClick={onRefresh}>
            {t('Refresh import status')}
          </Button>
        </div>
      )}
      {items.map((item) => {
        const setup = (item.kind === 'bot' ? bots : chats).find((entry) => entry.key === item.key)

        if (!setup) return null
        const model = item.kind === 'bot' ? modelForBot(item.key) : undefined
        const fileCheck =
          results && item.kind === 'bot' && 'files' in setup
            ? importFileCheck(setup.files, item.deliveredFiles)
            : undefined
        const created = item.state === 'applied'
        const avatar = item.kind === 'bot' ? preview.avatars?.[item.key] : undefined
        const manual = new Set(setup.manualTasks.map((task) => `${task.name}: ${task.reason}`))
        const warnings = item.warnings.filter((warning) => !manual.has(warning))

        return (
          <div key={`${item.kind}:${item.key}`} className="space-y-1">
            <SetupReview setup={setup} bots={bots} hideFiles={results}>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {typeof avatar === 'string' && avatar.startsWith('data:image/webp;base64,') && (
                  <img src={avatar} alt="" width={32} height={32} className="rounded-full" />
                )}
                <span className="text-secondary">
                  {item.kind === 'bot' ? t('Bot') : t('Group')}
                </span>
                {results && <span>{stateLabel(item.state)}</span>}
                {fileCheck && (
                  <span className="text-secondary" role="status">
                    {fileCheck.checked === undefined
                      ? t('We couldn’t confirm the files yet.')
                      : t('{checked} of {total} files verified', {
                          checked: fileCheck.checked,
                          total: fileCheck.total,
                        })}
                  </span>
                )}
                {created && (
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => onOpen(item.privateChatId ?? item.sessionId)}
                  >
                    {t('Open')}
                  </Button>
                )}
              </div>
            </SetupReview>
            {model && (
              <div className="px-3 text-xs text-secondary">
                {model.model ? (
                  <label className="flex items-center gap-2">
                    {model.toggle && (
                      <Checkbox
                        disabled={busy}
                        checked={model.checked}
                        onCheckedChange={model.toggle}
                      />
                    )}
                    <span>
                      {t('Model')} · <bdi>{model.model}</bdi>
                    </span>
                  </label>
                ) : model.loading ? (
                  t('Getting model settings…')
                ) : (
                  <span>
                    {t('The model isn’t available')} · {t('Default')}
                  </span>
                )}
              </div>
            )}
            {warnings.map((warning, index) => (
              <p className="text-xs text-status-warning" dir="auto" key={index}>
                {warning}
              </p>
            ))}
          </div>
        )
      })}
      <Accounts connections={results ? connections : []} />
      <section className="space-y-1">
        <h3 className="font-medium">{t('Test')}</h3>
        <p className="text-secondary">{migrationText.test()}</p>
      </section>
    </>
  )
}
