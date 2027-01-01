import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'

import { t } from '../../../i18n'

export type ProjectKind = 'simple' | 'code'

/** What a new project is: a plain one, or one with GitHub repositories. */
export function KindCards({
  kind,
  disabled,
  onChange,
}: {
  kind: ProjectKind
  disabled: boolean
  onChange: (kind: ProjectKind) => void
}) {
  const cards: { value: ProjectKind; title: string; text: string }[] = [
    { value: 'simple', title: t('Simple'), text: t('Campaign, event, content, study') },
    { value: 'code', title: t('With code'), text: t('One or more GitHub repositories') },
  ]

  return (
    <RadioGroup
      value={kind}
      onValueChange={onChange}
      aria-label={t('Project type')}
      disabled={disabled}
      className="grid grid-cols-2 gap-2"
    >
      {cards.map((card) => (
        <Radio.Root
          key={card.value}
          value={card.value}
          className="block min-h-[60px] cursor-pointer rounded-xl border border-line-control px-3 py-2.5 text-start outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus data-[checked]:border-action-primary data-[checked]:bg-action-primary/10 data-[checked]:ring-1 data-[checked]:ring-action-primary"
        >
          <span className="block font-semibold">{card.title}</span>
          <span className="block text-[12px] leading-snug text-secondary">{card.text}</span>
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}
