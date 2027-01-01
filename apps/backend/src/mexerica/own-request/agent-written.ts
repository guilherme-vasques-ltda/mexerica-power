// A message written with an Agent's access (MEP-3041). It carries the name of the person the Agent
// acts for, and nothing in it says who asked the Agent, so it is marked where it is made.
import { AsyncLocalStorage } from 'node:async_hooks'

const agentRequest = new AsyncLocalStorage<true>()

/** Runs a request that came with an Agent's credential. */
export const asAgentRequest = <T>(run: () => T): T => agentRequest.run(true, run)

export const byAgentRequest = () => agentRequest.getStore() === true

export const agentWrittenMark = () => (byAgentRequest() ? { agentWritten: true as const } : {})

export const keptAgentWritten = (metadata: { agentWritten?: unknown }) =>
  metadata.agentWritten === true ? { agentWritten: true as const } : {}
