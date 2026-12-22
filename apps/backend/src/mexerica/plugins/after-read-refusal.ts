import { toolError } from '@/lib/mcp/protocol'

const REFUSAL =
  'Not available in a turn that read data through Mexerica Plugins: only reading and replying to the owner in the private chat are allowed. Tell the owner, in their language, to ask again in a new message if they want this done.'
const EXTERNAL_REFUSAL =
  'This turn read external data. It can only read or reply privately to its owner. Ask the owner to start a new message for other actions.'

/** What a Bot is told when a tool is refused after a read (turn-guard.ts). */
export const refusedAfterRead = (external: boolean) =>
  toolError(external ? EXTERNAL_REFUSAL : REFUSAL)
