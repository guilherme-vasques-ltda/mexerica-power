import { createHash, randomUUID } from 'node:crypto'

import type { SignedIn } from '../account-request'

const processNonce = randomUUID()

export const attachmentScope = (account: SignedIn) =>
  createHash('sha256')
    .update(JSON.stringify([processNonce, account.api, account.userId, account.epoch]))
    .digest('hex')
