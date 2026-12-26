// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'
import { CopyButton } from '../../mexerica/bot-bridge/steps'
import { migrationText } from '../../mexerica/bot-migration/texts'
import { Button } from '../ui/button'

export function BotImportGuide({
  busy,
  saving,
  onSave,
}: {
  busy: boolean
  saving: boolean
  onSave: () => void
}) {
  return (
    <>
      <section className="space-y-1">
        <h3 className="font-semibold">OpenBot</h3>
        <p className="text-secondary">{migrationText.openBot()}</p>
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">Grok Bot</h3>
        <p className="text-secondary">{migrationText.grokBot()}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" disabled={busy} onClick={onSave}>
            {saving ? t('Saving…') : t('Save skill')}
          </Button>
          <CopyButton value={migrationText.request()} label={t('Copy message for Grok')} />
        </div>
      </section>
      <p className="text-xs text-tertiary">
        {t(
          'The preview expires after 30 minutes. Existing sign-ins, connector access and full chat history are not transferred.',
        )}
      </p>
    </>
  )
}
