import { Button } from '../../components/ui/button'
import { Kbd } from '../../components/ui/kbd'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

export function SuggestionKeys() {
  return (
    <span aria-hidden className="inline-flex items-center gap-1">
      <Kbd combo="tab" />
      <Kbd combo="right" />
    </span>
  )
}

/** Text stays transparent to pointer events so a click on it focuses the empty editor. */
export function UseSuggestion({ text, onUse }: { text: string; onUse: () => void }) {
  return (
    <>
      <span
        dir="auto"
        aria-hidden
        className="line-clamp-4 min-w-0 break-words text-[14.5px] leading-relaxed text-tertiary"
      >
        {text}
      </span>
      <Tooltip
        content={
          <>
            <span dir="auto" className="block break-words">
              {text}
            </span>
            <span className="mt-1 flex items-center gap-2">
              {t('Use suggestion')} <SuggestionKeys />
            </span>
          </>
        }
        trigger={
          <Button
            variant="ghost"
            size="xs"
            aria-label={`${t('Use suggestion')} · ${text}`}
            className="pointer-events-auto shrink-0 px-1"
            onClick={onUse}
          />
        }
      >
        <Kbd combo="tab" />
      </Tooltip>
    </>
  )
}
