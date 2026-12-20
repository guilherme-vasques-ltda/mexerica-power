// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { requireAuth } from '@/middleware/auth'
import { fetchLegalDocument } from '@/mexerica/legal-consent/documents'
import { readLegalConsent, saveLegalConsent } from '@/mexerica/legal-consent/store'

import type { AuthVariables } from '@/middleware/auth'

export const authLegalConsent = new Hono<{ Variables: AuthVariables }>()

authLegalConsent.get('/', requireAuth, async (c) => c.json(await readLegalConsent(c.get('userId'))))

authLegalConsent.put('/', requireAuth, async (c) =>
  c.json(await saveLegalConsent(c.get('userId'), await c.req.json().catch(() => null))),
)

authLegalConsent.get('/document/:doc', requireAuth, async (c) => {
  const doc = c.req.param('doc')

  if (doc !== 'terms' && doc !== 'privacy') {
    throw new AppError(400, 'invalid_legal_document', 'Document must be terms or privacy')
  }
  const lang =
    c.req.query('lang') ?? (c.get('user').language || c.req.header('Accept-Language')) ?? undefined

  return c.json(await fetchLegalDocument(doc, lang))
})
