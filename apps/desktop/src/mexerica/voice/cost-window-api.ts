/** Voice cost (MEP-947): the person's month, their cap saved, or a Bot's month. Parsed by the app. */
export type VoiceCostWindowApi = {
  mexericaVoiceCost(target?: { cap: number | null } | { botId: string }): Promise<unknown>
}
