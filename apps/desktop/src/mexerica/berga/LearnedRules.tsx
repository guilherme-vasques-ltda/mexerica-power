import { useRef } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { ruleEffect, ruleSubject } from './brief-model'

import type { LearnedRule } from './contract'

/** Every rule born from the person's answers, each one undone in a click. */
export function LearnedRules({
  rules,
  pending,
  onUndo,
}: {
  rules: LearnedRule[]
  pending: boolean
  onUndo: (id: string) => void
}) {
  const title = useRef<HTMLParagraphElement>(null)

  return (
    <div>
      <p ref={title} tabIndex={-1} className="font-medium text-primary outline-none">
        {t('What Berga learned')}
      </p>
      <p className="text-secondary">
        {t('Two equal answers in a row become a rule. You can undo it here.')}
      </p>
      {rules.length === 0 ? (
        <p className="mt-1 text-tertiary">{t('Nothing learned yet.')}</p>
      ) : (
        <ul className="mt-1 flex flex-col gap-1">
          {rules.map((rule) => (
            <li key={rule.id} className="flex min-h-8 items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-primary">{ruleSubject(rule)}</p>
                <p className="text-secondary">
                  {ruleEffect(rule)}
                  {rule.silenced > 0 && ` · ${t('Held back now: {n}', { n: rule.silenced })}`}
                </p>
              </div>
              <Button
                size="xs"
                variant="secondary"
                aria-label={`${t('Undo')}: ${ruleSubject(rule)}`}
                disabled={pending}
                onClick={() => {
                  // The row leaves with its button, so the title takes the focus.
                  title.current?.focus()
                  onUndo(rule.id)
                }}
              >
                {t('Undo')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
