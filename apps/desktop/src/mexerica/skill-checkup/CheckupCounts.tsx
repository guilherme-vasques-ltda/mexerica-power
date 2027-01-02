import { KINDS, MARKS } from './marks'

import type { AnalyzedSkill } from '../../../shared/mexerica/skill-checkup.ts'

/** How many skills are in each group. */
export function CheckupCounts({ skills }: { skills: readonly AnalyzedSkill[] }) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {KINDS.map((kind) => {
        const { Icon, ink, label, has } = MARKS[kind]

        return (
          <span key={kind} className="flex items-center gap-1.5">
            <Icon className={`h-3.5 w-3.5 ${ink}`} strokeWidth={2} />
            {label()}
            <span className="font-semibold tabular-nums text-main">
              {skills.filter(has).length}
            </span>
          </span>
        )
      })}
    </span>
  )
}
