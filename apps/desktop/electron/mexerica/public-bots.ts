import { serverOffersPublicBots } from '../../shared/mexerica/public-bots.ts'
import { agentAccount, callJson } from '../agent/http.ts'

export type PublicBotsDeps = {
  getAccount?: typeof agentAccount
  callApi?: typeof callJson<unknown>
}

/** Asked of the server before the app offers public Bots: any failure says no. */
export async function runPublicBotsAvailable(deps?: PublicBotsDeps): Promise<boolean> {
  try {
    const account = await (deps?.getAccount ?? agentAccount)()
    const features = await (deps?.callApi ?? callJson<unknown>)(
      'GET',
      '/agent/bots/capabilities',
      undefined,
      5000,
      account,
    )

    return serverOffersPublicBots((features as { publicBots?: unknown } | null)?.publicBots)
  } catch {
    return false
  }
}

export const publicBotsChannels = {
  'mexerica:publicBotsAvailable': () => runPublicBotsAvailable(),
}
