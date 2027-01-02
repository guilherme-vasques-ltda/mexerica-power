import { readCatastropheGuard } from '../../shared/mexerica/approval-default'
import { call } from '../atlas/client'

export const approvalDefaultChannels = {
  'mexerica:catastropheGuard': () =>
    readCatastropheGuard((path) => call('GET', path, undefined, { timeoutMs: 5000 })),
}
