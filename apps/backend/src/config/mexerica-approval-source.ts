import { bool } from './env'

export const approvalSourceEnabled = () => bool('MEXERICA_APPROVAL_SOURCE', true)
