// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** A Bot in the team directory; `public` Bots may be brought into any teammate's chat. */
export type TeamDirectoryBot = {
  sessionId: string
  name: string
  avatar: string
  /** What the Bot does, in its owner's words. */
  role?: string
  public: boolean
  reserved?: true
  /** One's own Bot with team MCP servers: whether teammates may use them. Older servers omit it. */
  teammatesMcp?: boolean
}

export type TeamDirectoryMember = {
  id: string
  name: string
  email: string
  avatarURL: string
  bots: TeamDirectoryBot[]
}

/** A chat a teammate brought a Bot into without its owner, as the owner's audit list shows it. */
export type BotGuestChat = {
  sessionId: string
  group: boolean
  title: string
  user: { id: string; name: string; email: string; avatarURL: string }
  lastActiveAt: string
  archived: boolean
  participation?: { from: string; to?: string }[]
}

export type BotGuestMessage = {
  index: number
  sender: { type: string; id: string; name: string } | null
  sentAt: string | null
  text: string
}
