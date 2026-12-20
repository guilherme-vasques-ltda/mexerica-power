import { encodePcm16Wav } from '../skyberga/voice/wav.ts'

import { approveResponsesAttachments } from './responses-attachments.ts'

import type {
  AttachmentRoute,
  AttachmentScope,
  AttachmentSource,
  Selection,
} from './responses-attachments.ts'

export const scope: AttachmentScope = {
  account: 'account-1',
  team: 'team-1',
  conversation: 'conversation-1',
  connectionRevision: 'revision-1',
  turn: 'turn-1',
}
export const route: AttachmentRoute = {
  protocol: 'openai-responses',
  savedFormat: 'openai-chat',
  provider: 'openai',
  credentials: 'api-key',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-6.3-astra',
}
export const pdf = {
  id: 'local-document',
  version: 'version-1',
  range: { kind: 'pdf', firstPage: 3, lastPage: 4, pageCount: 7 },
} as const satisfies Selection
export const audio = {
  id: 'local-recording',
  version: 'version-2',
  range: { kind: 'audio', startMs: 1500, endMs: 2500, durationMs: 4000 },
} as const satisfies Selection
export const pdfBytes = Buffer.from('%PDF-1.7\n% synthetic bytes for the wire contract\n%%EOF\n')
export const wavBytes = encodePcm16Wav(new Int16Array(16_000), 16_000)

export function source(selection: Selection, bytes: Uint8Array, check = () => {}) {
  return {
    version: selection.version,
    range: selection.range,
    size: bytes.length,
    check,
    open: () =>
      new ReadableStream({
        start: (stream) => {
          stream.enqueue(bytes)
          stream.close()
        },
      }),
  } satisfies AttachmentSource
}

export function options(selections: readonly Selection[] = [pdf, audio]) {
  return {
    scope,
    route,
    selections,
    consent: approveResponsesAttachments(scope, route, selections, 'Responda em português.'),
    signal: new AbortController().signal,
    check: () => {},
    prompt: 'Responda em português.',
    resolve: async (_scope: AttachmentScope, selection: Selection) =>
      selection.id === pdf.id ? source(pdf, pdfBytes) : source(audio, wavBytes),
  }
}
