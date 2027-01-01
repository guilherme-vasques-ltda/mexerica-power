/** A channel open to the team that the viewer is not in yet. */
export type OpenChannel = {
  sessionId: string
  title: string
  people: number
  agents: number
  /** Whether the viewer may write there, which also puts them in it. */
  canReply: boolean
}

export type OpenChannelsPage = { channels: OpenChannel[]; nextCursor: string | null }

export type ChannelsWindowApi = {
  /** Null on a server that does not list them. */
  mexericaOpenChannels(
    teamId: string,
    search?: string,
    cursor?: string,
  ): Promise<OpenChannelsPage | null>
  /** A new channel, already with who in the team sees it. */
  mexericaCreateChannel(
    teamId: string,
    title: string,
    generalAccess: 'none' | 'view' | 'reply',
  ): Promise<{ sessionId: string }>
  mexericaSetBotRole(teamId: string, bot: string, role: string): Promise<{ role: string }>
}
