import { AsyncLocalStorage } from 'node:async_hooks'

export const OPENAI_ASYNC_PATH = '/mexerica-openai-async'

export function isOpenAIAsyncPath(path: string): boolean {
  return path === OPENAI_ASYNC_PATH || path.startsWith(`${OPENAI_ASYNC_PATH}/`)
}

const providerRequest = new AsyncLocalStorage<true>()

export const privateOpenAIRequest = <T>(run: () => T): T => providerRequest.run(true, run)
export const isPrivateOpenAIRequest = () => providerRequest.getStore() === true
