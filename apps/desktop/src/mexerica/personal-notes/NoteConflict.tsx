import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { NoteFields } from './contract'

type Version = Pick<NoteFields, 'title' | 'body'>
const text = ({ title, body }: Version) => [title, body].filter(Boolean).join('\n\n')

export function NoteConflict({
  draft,
  saved,
  keepDraft,
  loadSaved,
}: {
  draft: Version
  saved: Version
  keepDraft: () => void
  loadSaved: () => void
}) {
  return (
    <section
      aria-label={t('Compare versions')}
      className="flex flex-col gap-2 rounded-md border border-main p-3 text-[12.5px]"
    >
      <p>{t('This note changed elsewhere while you were writing. Choose which version stays.')}</p>
      <div className="grid gap-2 md:grid-cols-2">
        <div>
          <h3 className="mb-1 font-semibold">{t('Your version')}</h3>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-surface-sunken p-2 font-sans">
            {text(draft)}
          </pre>
        </div>
        <div>
          <h3 className="mb-1 font-semibold">{t('Saved version')}</h3>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-surface-sunken p-2 font-sans">
            {text(saved)}
          </pre>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={keepDraft}>
          {t('Keep mine')}
        </Button>
        <Button size="sm" variant="secondary" onClick={loadSaved}>
          {t('Use the saved version')}
        </Button>
      </div>
    </section>
  )
}
