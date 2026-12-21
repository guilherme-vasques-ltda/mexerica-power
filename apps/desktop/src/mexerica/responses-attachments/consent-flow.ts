import {
  parseCapability,
  parseInspected,
  parseProof,
  parseReceipt,
  prepareIssue,
  sendMeta,
  windowApi,
} from './contract.ts'
import { defaultRange, isCandidatePath, toSelections } from './selection.ts'

import type {
  Capability,
  Destination,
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
export type SkipIssue = InspectIssue | 'pdf_only'
export type Skipped = { path: string; name: string; issue: SkipIssue }
export type Offer = {
  limits: Limits
  picked: Picked[]
  skipped: Skipped[]
  destination?: Destination
}
/** A connection test that did not pass: the draft stays and the next send goes as before. */
export type TestStopped = 'test_declined' | 'test_failed'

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

const proofs = new Set<string>()
const proofKey = ({ instanceId, teamId, conversationId, model }: ConsentContext) =>
  JSON.stringify([instanceId, teamId, conversationId, model])

/** Forgets the connection tests of this window, as a new page would. */
export function resetConnectionTests() {
  proofs.clear()
}

/**
 * The selected Claude or Google connection reads a PDF only after a test the person confirms in
 * the app's own window. A passed test is not asked again; a declined or failed one is not asked
 * again in this conversation, and that send keeps its draft.
 */
async function capabilityFor(
  paths: readonly string[],
  context: ConsentContext,
  api: ResponsesAttachmentsWindowApi,
): Promise<Capability | TestStopped | null> {
  const capabilityOf = api.mexericaResponsesAttachmentsCapability
  const scope = { teamId: context.teamId, chatId: context.conversationId }
  const read = async () =>
    capabilityOf
      ? parseCapability(
          await capabilityOf(context.instanceId, context.model, scope).catch(() => null),
          context.model,
        )
      : null
  const found = await read()
  const key = proofKey(context)
  const prove = api.mexericaProveOriginalPdf

  if (found || !prove || proofs.has(key) || !paths.some((path) => /\.pdf$/i.test(path)))
    return found
  const status = parseProof(
    await prove({ instanceId: context.instanceId, model: context.model, ...scope }).catch(
      () => null,
    ),
  )

  if (status === 'route') return null
  if (status !== 'ok') {
    proofs.add(key)

    return status === 'cancelled' ? 'test_declined' : 'test_failed'
  }
  const proved = await read()

  return proved?.version === 2 ? proved : 'test_failed'
}

/**
 * What to ask before a send, or null when the host does not offer selected media.
 * Refusing local inspection cancels the whole send. Only the host reads files. Every other
 * file is listed as skipped, because a turn with a receipt carries no other attachment.
 */
export async function offerFor(
  paths: readonly string[],
  context: ConsentContext,
  api: ResponsesAttachmentsWindowApi | null = windowApi(),
): Promise<Offer | TestStopped | 'cancelled' | null> {
  const candidates = paths.filter(isCandidatePath)

  if (candidates.length === 0 || !api?.mexericaResponsesAttachmentsCapability) return null
  const capability = await capabilityFor(candidates, context, api)

  if (!capability || typeof capability === 'string') return capability
  const inspect = api.mexericaInspectResponsesAttachments

  if (!inspect || !api.mexericaPrepareResponsesAttachments) return 'cancelled'
  const result: unknown = await inspect(candidates).catch(() => null)

  if (!Array.isArray(result) || result.length !== candidates.length) return 'cancelled'
  const picked: Picked[] = []
  const skipped: Skipped[] = []
  const pdfOnly = capability.version === 2

  for (const path of paths)
    if (!isCandidatePath(path)) skipped.push({ path, name: baseName(path), issue: 'unsupported' })
  for (const [index, path] of candidates.entries()) {
    const inspected = parseInspected(result[index])

    if (!inspected.ok) skipped.push({ path, name: baseName(path), issue: inspected.issue })
    else if (pdfOnly && inspected.file.kind !== 'pdf')
      skipped.push({ path, name: inspected.file.name, issue: 'pdf_only' })
    else
      picked.push({
        path,
        file: inspected.file,
        range: defaultRange(inspected.file, capability.limits),
      })
  }

  return {
    limits: capability.limits,
    picked,
    skipped,
    ...(capability.version === 2 && { destination: capability.destination }),
  }
}

/** Turns the person's confirmation into a one-time local receipt for this send only. */
export async function prepareConsent(
  picked: readonly Picked[],
  context: ConsentContext,
  prompt: string,
  api: ResponsesAttachmentsWindowApi | null = windowApi(),
  newTurnId: () => string = () => crypto.randomUUID(),
  destination?: Destination,
): Promise<SendMeta> {
  const prepare = api?.mexericaPrepareResponsesAttachments

  if (!prepare) throw new PrepareError('unsupported')
  if (picked.some(({ range }) => range.kind === 'pdf' && !wholePdf(range)))
    throw new PrepareError('unsupported')
  if (destination && (destination.model !== context.model || picked.length !== 1))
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
      ...(destination && { capabilityVersion: 2 as const }),
    })
  } catch (err) {
    throw new PrepareError(prepareIssue(err))
  }
  const receipt = parseReceipt(answer)

  if (!receipt) throw new PrepareError('unavailable')

  return sendMeta(receipt, turnId)
}
