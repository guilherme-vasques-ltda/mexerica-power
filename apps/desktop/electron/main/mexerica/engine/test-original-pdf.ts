import { PDFDocument } from 'pdf-lib'

import { approveResponsesAttachments } from './responses-attachments.ts'

import type {
  CapabilityInput,
  ModelIdentity,
} from '../../../../shared/mexerica/model-profile/types.ts'
import type { OriginalPdfAdmission } from './original-pdf.ts'

export const pdfScope = {
  account: 'account',
  team: 'team',
  conversation: 'chat',
  connectionRevision: 'revision',
  turn: 'turn',
}
export const pdfSelection = {
  id: 'selected-file',
  version: 'local-version',
  range: { kind: 'pdf', firstPage: 1, lastPage: 1, pageCount: 1 } as const,
}

function approvedProfile(identity: ModelIdentity): CapabilityInput {
  const scope = {
    team: pdfScope.team,
    person: pdfScope.account,
    target: { kind: 'device', reference: 'fixture-device' } as const,
    binding: 'binding',
    bindingRevision: pdfScope.connectionRevision,
    credentialRevision: 'credential',
    termsRevision: 'terms',
  }
  const now = Date.now()
  const observedAt = new Date(now - 60_000).toISOString()
  const expiresAt = new Date(now + 60_000).toISOString()
  const timing = { observedAt, expiresAt }
  const approval = {
    status: 'yes',
    evidence: [{ kind: 'authorization', reference: 'fixture-approval', observedAt }],
  } as const
  const delivery = { client: 'client', adapter: 'adapter', session: 'session', server: 'server' }

  return {
    identity,
    scope,
    delivery,
    now: new Date(now).toISOString(),
    implementation: approval,
    policy: approval,
    choice: approval,
    observation: {
      ...timing,
      schemaVersion: 1,
      identity,
      scope,
      access: { type: 'api-key', payer: 'fixture-payer' },
      authorization: approval,
      advertised: approval,
      proofs: [
        {
          ...timing,
          schemaVersion: 1,
          identity,
          scope,
          delivery,
          kind: 'operation',
          outcome: 'supported',
          reference: 'fixture-operation-probe',
          cost: 'free',
        },
      ],
    },
  }
}

export async function originalPdfFixture(route: OriginalPdfAdmission['route'], channel: string) {
  const doc = await PDFDocument.create()

  doc.addPage()
  const bytes = await doc.save()
  const profile = approvedProfile({
    provider: route.provider,
    channel,
    model: route.model,
    operation: 'document',
  })
  const state: {
    opens: number
    releases: number
    profile: CapabilityInput | null
    bytes: Uint8Array
  } = {
    opens: 0,
    releases: 0,
    profile,
    bytes,
  }
  const controller = new AbortController()
  const options: OriginalPdfAdmission = {
    scope: pdfScope,
    route,
    selections: [pdfSelection],
    consent: approveResponsesAttachments(pdfScope, route, [pdfSelection], 'What is on page one?'),
    prompt: 'What is on page one?',
    signal: controller.signal,
    check: () => {},
    access: () => state.profile && { account: pdfScope.account, capability: state.profile },
    resolve: async () => ({
      version: pdfSelection.version,
      range: pdfSelection.range,
      size: state.bytes.length,
      check: () => {},
      open: () =>
        new ReadableStream<Uint8Array>({
          start(stream) {
            state.opens++
            stream.enqueue(state.bytes)
            stream.close()
          },
        }),
      release: () => {
        state.releases++
      },
    }),
  }

  return { bytes, state, controller, options }
}
