import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { Kbd } from '../../components/ui/kbd'
import { t } from '../../i18n'

/** The suggestion itself sits in the empty editor. The button also reads it out. */
export function UseSuggestion({ text, onUse }: { text: string; onUse: (text: string) => void }) {
  const id = useId()

  return (
    <>
      <span id={id} className="sr-only">
        {text}
      </span>
      <Button
        variant="ghost"
        size="xs"
        title={text}
        aria-describedby={id}
        onClick={() => onUse(text)}
      >
        {t('Use')}
        <span aria-hidden className="inline-flex gap-1">
          <Kbd combo="tab" />
          <Kbd combo="right" />
        </span>
      </Button>
    </>
  )
}
