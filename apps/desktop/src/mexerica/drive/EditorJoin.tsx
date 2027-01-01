import { useId } from 'react'

import { t } from '../../i18n'

import type { Clash } from './mergeDraft'

function Side({ label, text }: { label: string; text: string }) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-xs text-tertiary">{label}</dt>
      <dd>
        <pre
          dir="auto"
          className="selectable rounded-lg border border-line-control/80 px-3 py-2 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap"
        >
          {text || <span className="text-tertiary">{t('Nothing here')}</span>}
        </pre>
      </dd>
    </div>
  )
}

/** The parts both edits changed, the current version beside the person's text. */
export function Clashes({ clashes, version }: { clashes: Clash[]; version: number }) {
  const heading = useId()
  const names = {
    title: t('Title'),
    folder: t('Folder'),
    template: t('Template'),
    content: t('Text'),
  }

  return (
    <section aria-labelledby={heading} className="space-y-3">
      <h3 id={heading} className="text-[13px] font-medium">
        {t('Your draft and the current version both changed these parts')}
      </h3>
      <ul className="space-y-3">
        {clashes.map((clash, index) => (
          <li key={index} className="space-y-1">
            <h4 className="text-xs font-medium text-secondary">{names[clash.field]}</h4>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Side label={t('Current version · v{n}', { n: version })} text={clash.theirs} />
              <Side label={t('Your draft')} text={clash.mine} />
            </dl>
          </li>
        ))}
      </ul>
    </section>
  )
}
