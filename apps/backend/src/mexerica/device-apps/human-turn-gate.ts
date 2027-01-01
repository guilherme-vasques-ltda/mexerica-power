// Imported by routes/agent.ts ahead of the Nuphos chat route, so the recorder runs first.
import { agent } from '@/routes/agent/router'

import { humanTurnRecorder } from './human-turn'

agent.use('/chat', humanTurnRecorder())
agent.use('/review/chat', humanTurnRecorder())
