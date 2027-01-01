import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { Check } from 'lucide-react'
import { useId } from 'react'

import { t } from '../../../i18n'
import { MemberChecks } from '../MemberChecks'

import { visibilityOptions } from './visibility-options'

import type { ProjectDraft, ProjectVisibility } from '../contract'

/** Who sees a project, each choice saying what it gives. */
export function VisibilityRadios({
  teamId,
  visibility,
  memberIds,
  onChange,
}: {
  teamId: string
  visibility: ProjectVisibility
  memberIds: string[]
  onChange: (patch: Partial<ProjectDraft>) => void
}) {
  const titleId = useId()

  return (
    <div className="space-y-1.5">
      <div id={titleId} className="font-medium">
        {t('Who sees it')}
      </div>
      <RadioGroup
        value={visibility}
        onValueChange={(value: ProjectVisibility) => onChange({ visibility: value })}
        aria-labelledby={titleId}
      >
        {visibilityOptions().map((option) => (
          <Radio.Root
            key={option.value}
            value={option.value}
            className="group flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{option.label}</span>
              <span className="block text-[12px] text-secondary">{option.text}</span>
            </span>
            <span
              aria-hidden
              className="flex size-5 shrink-0 items-center justify-center rounded-full border border-line-control text-transparent group-data-[checked]:border-action-primary group-data-[checked]:bg-action-primary group-data-[checked]:text-inverse"
            >
              <Check className="size-3.5" />
            </span>
          </Radio.Root>
        ))}
      </RadioGroup>
      {visibility === 'members' && (
        <MemberChecks teamId={teamId} memberIds={memberIds} onChange={onChange} />
      )}
    </div>
  )
}
