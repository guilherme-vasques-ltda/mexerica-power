// The picture of an option as it is kept: authorized like a question's files, narrowed to images,
// and apart from MEXERICA_DECISION_FILES, which keeps general attachments off.
import { ownReadyGroups } from '@/mexerica/question-files/own-groups'

import { optionDetailsProblem } from './check'
import { strictOptionDetails } from './fields'

import type { Card } from './check'
import type { AskedOptionDetail, OptionDetail } from './types'
import type { DecisionQuestion } from '@/lib/agent/tools-skilled/types'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { OwnGroup } from '@/mexerica/question-files/own-groups'

const PICTURES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

type Asked = { optionDetails?: AskedOptionDetail[] }
type Kept = { optionDetails?: OptionDetail[] }

export type AskedCard = Card & Asked & { questions?: DecisionQuestion[] }

type Refused = { refused: string }

function keptDetail(
  { image, ...detail }: AskedOptionDetail,
  groups: OwnGroup[],
): OptionDetail | Refused {
  if (!image) return detail
  const { groupId, fileName, ...shown } = image
  const files = groups.find(({ group }) => group._id.toHexString() === groupId)?.items ?? []
  const named = fileName
    ? files.filter((file) => file.relPath === fileName || file.fileName === fileName)
    : files
  const [file] = named
  const about = `\`optionDetails\` image of ${JSON.stringify(detail.option)}`

  if (named.length !== 1 || !file)
    return { refused: `${about}: name one file of the group in \`fileName\`.` }
  if (!file.contentType || !PICTURES.has(file.contentType))
    return { refused: `${about} must be a PNG, JPEG, GIF or WebP.` }

  return {
    ...detail,
    image: { groupId, fileId: file._id.toHexString(), contentType: file.contentType, ...shown },
  }
}

/** The tools advertise a bare list, so its shape is checked here. */
function shapeProblem({ optionDetails }: Asked): string | null {
  const issues = strictOptionDetails.optional().safeParse(optionDetails).error?.issues
  const problems = issues?.map(({ path, message }) => `${path.join('.')}: ${message}`)

  return problems ? `Invalid \`optionDetails\`: ${problems.join('; ')}` : null
}

function parsedChoice(choice: Asked): Asked {
  const { optionDetails } = choice

  return optionDetails
    ? { ...choice, optionDetails: strictOptionDetails.parse(optionDetails) }
    : choice
}

/** The card's details with resolved ids, the same shape as asked, or why they cannot be kept. */
export async function keptOptionDetails<T extends AskedCard>(
  ctx: PreviewToolContext,
  ownerUserId: string,
  card: T,
): Promise<(Kept & { questions?: DecisionQuestion[] }) | string> {
  const given = [card, ...(card.questions ?? [])] as Asked[]
  const malformed = given.map(shapeProblem).find(Boolean)

  if (malformed) return malformed
  const choices = given.map(parsedChoice)
  const [asked, ...parts] = choices
  const problem = optionDetailsProblem({
    ...card,
    ...asked,
    ...(card.questions && { questions: parts as DecisionQuestion[] }),
  })

  if (problem) return problem
  const ids = choices.flatMap(
    (choice) => choice.optionDetails?.flatMap(({ image }) => image?.groupId ?? []) ?? [],
  )
  const groups = ids.length ? await ownReadyGroups(ctx, ownerUserId, ids) : []

  if (typeof groups === 'string') return `\`optionDetails\`: ${groups}`
  const kept: Kept[] = []

  for (const choice of choices) {
    if (!choice.optionDetails) {
      kept.push(choice as Kept)
      continue
    }
    const details = choice.optionDetails.map((detail) => keptDetail(detail, groups))
    const refused = details.find((detail) => 'refused' in detail)

    if (refused) return refused.refused
    kept.push({ ...choice, optionDetails: details as OptionDetail[] })
  }
  const [own, ...questions] = kept

  return {
    ...(own?.optionDetails ? { optionDetails: own.optionDetails } : {}),
    ...(card.questions ? { questions: questions as DecisionQuestion[] } : {}),
  }
}
