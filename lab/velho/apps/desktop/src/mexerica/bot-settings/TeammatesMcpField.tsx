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
        {t('Teammates can use the team’s connectors through this Agent')}
      </label>
      <p id={descriptionId} className="pl-6 text-[12px] leading-relaxed text-tertiary">
        {t(
          'In the conversations of this Agent that you share, teammates can see and change what is in the MCP servers you chose for it, even without being Administrators.',
        )}{' '}
        {t(
          'When something asks for approval, whoever wrote is the one who approves. With Full Access on, nothing asks for approval, not even for teammates. This works only while you are a team Administrator.',
        )}
      </p>
    </div>
  )
}
