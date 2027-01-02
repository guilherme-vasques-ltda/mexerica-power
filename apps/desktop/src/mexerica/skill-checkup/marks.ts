import { CircleCheck, CircleOff, Copy, TriangleAlert } from 'lucide-react'

import { t } from '../../i18n'

import type { AnalyzedSkill } from '../../../shared/mexerica/skill-checkup.ts'

const having = (kind: string) => (skill: AnalyzedSkill) =>
  skill.problems.some((problem) => problem.kind === kind)

export const KINDS = ['attention', 'twin', 'off', 'ok'] as const

/** The groups of Analyze all. A skill can be in more than one of the first three. */
export const MARKS = {
  attention: {
    Icon: TriangleAlert,
    ink: 'text-status-warning',
    label: () => t('Attention'),
    has: having('attention'),
  },
  twin: {
    Icon: Copy,
    ink: 'text-status-attention',
    label: () => t('Repeated|skill'),
    has: having('twin'),
  },
  off: {
    Icon: CircleOff,
    ink: 'text-status-danger',
    label: () => t('Does not load'),
    has: having('off'),
  },
  ok: {
    Icon: CircleCheck,
    ink: 'text-status-success',
    label: () => t('Good to use'),
    has: ({ problems }: AnalyzedSkill) => problems.length === 0,
  },
}
