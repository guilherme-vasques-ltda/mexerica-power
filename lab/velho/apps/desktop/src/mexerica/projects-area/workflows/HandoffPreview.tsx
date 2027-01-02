import { t } from '../../../i18n'

import type { HandoffExcerpt, HandoffPreview as Preview } from './contract'

function excerptState(excerpt: HandoffExcerpt) {
  switch (excerpt.state) {
    case 'complete':
      return t('Full text')
    case 'partial':
      return t('Partial text')
    case 'absent':
      return t('Nothing to send')
    case 'omitted':
      return t('Omitted')
  }
}

function Excerpt({ label, excerpt }: { label: string; excerpt: HandoffExcerpt }) {
  return (
    <div className="space-y-1">
      <dt className="font-medium text-main">{label}</dt>
      <dd className="text-tertiary">{excerptState(excerpt)}</dd>
      {'text' in excerpt && (
        <dd
          dir="auto"
          className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-main"
        >
          {excerpt.text}
        </dd>
      )}
    </div>
  )
}

export function HandoffPreview({ preview }: { preview: Preview }) {
  return (
    <div className="space-y-2.5">
      <h3 className="font-semibold text-main">{t('What the next Agent receives')}</h3>
      <dl className="space-y-2.5">
        <Excerpt label={t('Original request')} excerpt={preview.input} />
        <Excerpt label={t('Previous result')} excerpt={preview.previousOutput} />
        {preview.guidance && (
          <div className="space-y-1">
            <dt className="font-semibold text-main">{t('Guidance sent in full')}</dt>
            <dd
              dir="auto"
              className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-main"
            >
              {preview.guidance}
            </dd>
          </div>
        )}
      </dl>
    </div>
  )
}
