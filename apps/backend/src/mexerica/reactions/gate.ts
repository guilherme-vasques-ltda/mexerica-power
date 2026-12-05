// Imported by routes/agent.ts ahead of the Nuphos reaction routes, so the gate runs first.
import { agent } from '@/routes/agent/router'

import { NUPHOS_REACTION_PATH, reactionRoutesGate } from './routes'

agent.use(NUPHOS_REACTION_PATH, reactionRoutesGate())
