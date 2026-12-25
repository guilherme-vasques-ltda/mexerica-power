// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { directLine } from '../../skyberga/live/live-step-copy.ts'
import { isBarDestination } from '../../../../../../packages/skyberga/src/bar.ts'
import type { LiveStepLine } from '../../skyberga/live/live-step-copy.ts'
import type { EndingKind, HoldFor } from './hold.ts'
import type { WorkStep } from './work-step.ts'

const same = <T>(values: readonly T[]): T | null =>
  values.every((value) => value === values[0]) ? (values[0] ?? null) : null

export function endingOf(
  steps: readonly WorkStep[],
  index: number,
  kind: EndingKind,
  site?: string | null,
): HoldFor {
  const marks = steps.slice(index).flatMap(({ mark }) => (mark?.ends === kind ? [mark] : []))

  if (marks.length === 1 && marks[0]?.what === 'form' && site) {
    const host = new URL(site).hostname

    return { kind, count: 1, what: 'form', to: isBarDestination(host) ? host : null }
  }

  return {
    kind,
    count: marks.length,
    what: same(marks.map(({ what }) => what)) ?? 'other',
    to: same(marks.map(({ to }) => to)),
  }
}

export function activityOf(next?: WorkStep): LiveStepLine {
  if (!next) return { kind: 'doing', doing: 'check', label: '' }
  if (next.direct) return directLine(next.direct)
  const { action } = next.step

  return {
    kind: 'doing',
    doing:
      action === 'type_text'
        ? 'type'
        : action === 'click' && next.step.args.button === 'right'
          ? 'right_click'
          : action,
    label: action === 'type_text' ? '' : next.selector.redactedLabel,
  }
}
