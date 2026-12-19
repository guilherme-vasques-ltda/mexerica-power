/** Audio tools for Bots (MEP-945): with no body, read; with one, save. Answers are parsed by the app. */
export type AudioToolsWindowApi = {
  mexericaAudioTools(
    teamId: string,
    target: { service: string } | { botId: string },
    body?: unknown,
  ): Promise<unknown>
}
