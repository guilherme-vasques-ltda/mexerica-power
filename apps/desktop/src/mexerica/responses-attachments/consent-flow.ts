import {
  parseCapability,
  parseInspected,
  parseReceipt,
  prepareIssue,
  sendMeta,
  windowApi,
} from './contract.ts'
import { defaultRange, isCandidatePath, toSelections } from './selection.ts'

import type {
  InspectIssue,
  Limits,
  PdfRange,
  PrepareIssue,
  ResponsesAttachmentsWindowApi,
  SendMeta,
} from './contract.ts'
import type { Picked } from './selection.ts'

/** Where the reply goes; the host checks every field again before it keeps a grant. */
export type ConsentContext = {
  instanceId: string
  teamId: string
  conversationId: string
  model: string
  modelLabel: string
  provider: string
}
export type Skipped = { path: string; name: string; issue: InspectIssue }
export type Offer = { limits: Limits; picked: Picked[]; skipped: Skipped[] }

export class PrepareError extends Error {
  readonly issue: PrepareIssue

  constructor(issue: PrepareIssue) {
    super(issue)
    this.issue = issue
  }
}

const wholePdf = ({ firstPage, lastPage, pageCount }: PdfRange) =>
  firstPage === 1 && lastPage === pageCount

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path

/**
 * What to ask before a send, or null when the host does not offer selected media.
 * Refusing local inspection cancels the whole send. Only the host reads files. Every other
 * file is listed as skipped, because a turn with a receipt carries no other attachment.
 */
export async function offerFor(
  paths: readonly string[],
  context: ConsentContext,
  api: ResponsesAttachmentsWindowApi | null = windowApi(),
): Promise<Offer | 'cancelled' | null> {
  const candidates = paths.filter(isCandidatePath)
  const capabilityOf = api?.mexericaResponsesAttachmentsCapability

  if (candidates.length === 0 || !capabilityOf) return null
  const capability = parseCapability(
    await capabilityOf(context.instanceId, context.model).catch(() => null),
  )

  if (!capability) return null
  const inspect = api.mexericaInspectResponsesAttachments

  if (!inspect || !api.mexericaPrepareResponsesAttachments) return 'cancelled'
  const result: unknown = await inspect(candidates).catch(() => null)

  if (!Array.isArray(result) || result.length !== candidates.length) return 'cancelled'
  const picked: Picked[] = []
  const skipped: Skipped[] = []

  for (const path of paths)
    if (!isCandidatePath(path)) skipped.push({ path, name: baseName(path), issue: 'unsupported' })
  for (const [index, path] of candidates.entries()) {
    const inspected = parseInspected(result[index])

    if (!inspected.ok) skipped.push({ path, name: baseName(path), issue: inspected.issue })
    else
      picked.push({
        path,
        file: inspected.file,
        range: defaultRange(inspected.file, capability.limits),
      })
  }

  return { limits: capability.limits, picked, skipped }
}

/** Turns the person's confirmation into a one-time local receipt for this send only. */
export async function prepareConsent(
  picked: readonly Picked[],
  context: ConsentContext,
  prompt: string,
  api: ResponsesAttachmentsWindowApi | null = windowApi(),
  newTurnId: () => string = () => crypto.randomUUID(),
): Promise<SendMeta> {
  const prepare = api?.mexericaPrepareResponsesAttachments

  if (!prepare) throw new PrepareError('unsupported')
  if (picked.some(({ range }) => range.kind === 'pdf' && !wholePdf(range)))
    throw new PrepareError('unsupported')
  const turnId = newTurnId()
  let answer: unknown

  try {
    answer = await prepare({
      instanceId: context.instanceId,
      teamId: context.teamId,
      conversationId: context.conversationId,
      turnId,
      model: context.model,
      prompt,
      selections: toSelections(picked),
    })
  } catch (err) {
    throw new PrepareError(prepareIssue(err))
  }
  const receipt = parseReceipt(answer)

  if (!receipt) throw new PrepareError('unavailable')

  return sendMeta(receipt, turnId)
}
