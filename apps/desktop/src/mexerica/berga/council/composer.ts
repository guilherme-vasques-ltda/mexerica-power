import { seedChannelComposer } from '../../../components/channels/channelSeed'
import { t } from '../../../i18n'

import type { CouncilDraft, CouncilRequest } from '../../../../shared/mexerica/council'

const bullets = (lines: string[]) => lines.map((line) => `- ${line}`).join('\n')

export function askBergaInstead(draft: CouncilDraft) {
  const text = [
    draft.question,
    ...(
      [
        [t('Alternatives'), draft.options],
        [t('Facts'), draft.facts],
        [t('Council constraints'), draft.constraints],
      ] as const
    )
      .filter(([, lines]) => lines.length)
      .map(([label, lines]) => `${label}\n${bullets(lines)}`),
  ].join('\n\n')

  seedChannelComposer(draft.originSessionId, text, { append: true })
}

export function addCouncilPlan(request: CouncilRequest) {
  if (!request.result) return
  const lead = t('Draft a plan for this decision for me to review.')
  const text = [lead, request.question, request.result.recommendation].join('\n\n')

  seedChannelComposer(request.originSessionId, text, { append: true })
}
