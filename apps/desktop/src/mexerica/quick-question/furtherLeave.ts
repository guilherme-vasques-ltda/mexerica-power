import { parseAtlasError } from '../../api/errors'
import { openInApp } from '../../app/workspace/openInApp'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { placeErrorOf } from '../drive/place'

import { parseContinuation } from './parse.ts'
import { savePersonalCopy } from './saveCopy.ts'
import { addExcerptToDraft } from './toDraft.ts'

import type { ContinuedRead } from './SourceChoices.tsx'
import type { DriveInput } from '../drive/contract'

export function openPersonalDrive(teamId: string) {
  openInApp(
    pageLocationForNavigation(emptyNavigation({ kind: 'team', teamId }, 'team.documents')).href,
  )
}

export function furtherTitle(question: string) {
  return (
    question
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 160) || t('Quick question')
  )
}

export function continuationLost(error: unknown) {
  const { code } = parseAtlasError(error)
  const status = (error as { status?: number }).status

  return (
    status === 404 ||
    code === 'research_continuation_unavailable' ||
    Boolean(code?.startsWith('research_'))
  )
}

const lostRead = (): ContinuedRead => ({ version: 1, text: '', reading: 'partial', lost: true })

/** The rest of one page. A missing or expired part stays on screen as unavailable. */
export async function readFurther(ask: () => Promise<unknown>): Promise<ContinuedRead | undefined> {
  try {
    return parseContinuation(await ask())
  } catch (error) {
    if (continuationLost(error)) return lostRead()
    toast.apiError(t('Could not read the rest.'), error, { fallback: t('Try again') })

    return undefined
  }
}

export async function leaveForAgent(input: {
  teamId: string
  userId: string
  botId: string
  text: string
  once: string
}): Promise<'added' | 'lost' | 'busy' | 'failed'> {
  try {
    return await addExcerptToDraft(input)
  } catch (error) {
    const status = (error as { status?: number }).status

    if (status === 403 || status === 404) {
      toast.apiError(t('You can’t open this chat'), error, {
        fallback: t('Check your connection and try again.'),
      })

      return 'lost'
    }
    toast.apiError(t('Check your connection and try again.'), error, {
      fallback: t('Check your connection and try again.'),
    })

    return 'failed'
  }
}

export async function leaveForDrive(teamId: string, input: DriveInput) {
  const outcome = await savePersonalCopy(teamId, input)

  if (outcome.kind === 'failed')
    toast.apiError(t('Could not save to Drive'), outcome.error, {
      fallback: placeErrorOf(outcome.error) ?? t('Try again'),
    })

  return outcome
}
