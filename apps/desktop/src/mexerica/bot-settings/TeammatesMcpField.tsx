import { useId } from 'react'

import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

/** Whether teammates writing in this Agent's shared conversations may use its team MCP servers. */
export function TeammatesMcpField({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const descriptionId = useId()

  return (
    <div className="space-y-1.5">
      <label className="flex w-fit cursor-pointer items-center gap-2 text-[13px] text-secondary">
        <Checkbox checked={checked} onCheckedChange={onChange} aria-describedby={descriptionId} />
        {t('Teammates can use the team’s MCP servers')}
      </label>
      <p id={descriptionId} className="pl-6 text-[12px] leading-relaxed text-tertiary">
        {t(
          'In a conversation of this Agent that you share, whoever writes can use the MCP servers you chose for it: see and change what is in them, and use their texts in the / menu, without being an Administrator.',
        )}{' '}
        {t(
          'What asks for approval still asks, now to whoever wrote, and the conversation shows who that was. This works only while you are a team Administrator.',
        )}
      </p>
    </div>
  )
}
