import { isDeepStrictEqual } from 'node:util'

import { GOOGLE_ACCESS_TERMS_VERSION } from '../../../../shared/mexerica/google-access.ts'

import { originalPdfInstructions, withOriginalPdf } from './original-pdf.ts'
import { attachmentError } from './responses-attachment-bytes.ts'

import type { GoogleAccessView } from '../../../../shared/mexerica/google-access.ts'
import type { createGoogleAccess } from '../google-access.ts'
import type { OriginalPdfAdmission } from './original-pdf.ts'

type Grant = NonNullable<Awaited<ReturnType<ReturnType<typeof createGoogleAccess>['authority']>>>
type Authority = Omit<Grant, 'billing'> & { billing: GoogleAccessView['billing'] }
type Part = { text: string } | { inlineData: { mimeType: 'application/pdf'; data: string } }
type Request = {
  systemInstruction: { parts: [{ text: string }] }
  contents: [{ role: 'user'; parts: Part[] }]
}

export async function withGeminiOriginalPdf<T>(
  options: OriginalPdfAdmission & { googleAuthority: () => Promise<Authority | null> },
  inspect: (body: Request, authorize: () => void) => T,
) {
  const { access, googleAuthority, signal } = options
  const destination = {
    identity: {
      provider: 'google',
      channel: 'generate-content',
      model: options.route.model,
      operation: 'document',
    } as const,
    protocol: 'google-generate-content',
    savedFormat: 'openai-chat',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  }
  const currentGrant = async () => {
    signal.throwIfAborted()
    const grant = await googleAuthority()

    signal.throwIfAborted()
    const profile = access()?.capability

    if (
      grant?.termsVersion !== GOOGLE_ACCESS_TERMS_VERSION ||
      (grant.billing !== 'declared-active' && grant.billing !== 'verified-active') ||
      profile?.scope.credentialRevision !== grant.credentialRevision ||
      profile.scope.termsRevision !== grant.termsRevision ||
      profile.observation?.access?.project !== grant.projectId ||
      profile.observation.access.region !== grant.countryCode
    )
      throw attachmentError('unavailable')

    return grant
  }
  const pinned = structuredClone(await currentGrant())

  return withOriginalPdf(options, destination, 14_000_000, 1000, async (data, authorize) => {
    if (!isDeepStrictEqual(pinned, await currentGrant())) throw attachmentError('unavailable')
    authorize()
    const parts: Part[] = [
      { inlineData: { mimeType: 'application/pdf', data } },
      { text: options.prompt },
    ]

    try {
      return inspect(
        {
          systemInstruction: { parts: [{ text: originalPdfInstructions }] },
          contents: [{ role: 'user', parts }],
        },
        authorize,
      )
    } finally {
      parts.length = 0
    }
  })
}
