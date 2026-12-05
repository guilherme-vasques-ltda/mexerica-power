// Imported by routes/agent.ts ahead of the Nuphos tool approval route, so the gate runs first.
import { agent } from '@/routes/agent/router'

import { DEVICE_APP_APPROVAL_PATH, deviceAppApprovalGate } from './approval'

agent.use(DEVICE_APP_APPROVAL_PATH, deviceAppApprovalGate)
