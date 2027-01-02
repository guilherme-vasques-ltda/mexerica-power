import type {
  AgentConversation,
  AgentConversationDetail,
  AgentConversationsPage,
} from '../../src/api/agent-types.ts'

export type ListedConversation = AgentConversation
export type ReadConversation = AgentConversationDetail
/** A page also carries its rows' parents it left out. */
export type ListedPage = AgentConversationsPage & { parents?: AgentConversation[] }

/** A message as this computer keeps it: who, when and what was written. Nothing else of it. */
export type KeptMessage = {
  id: string
  role: 'user' | 'assistant'
  author?: string
  at?: string
  text: string
  /** It also had something that is not kept, such as a file or a step of the Agent. */
  more?: true
}

export type KeptChatsWindowApi = {
  /** The Chats the last listing of this team showed, until the server lists them again. */
  mexericaKeptChats(teamId: string): Promise<AgentConversation[]>
  /** The last messages of a chat opened before; null when none are kept. */
  mexericaKeptChat(teamId: string, sessionId: string): Promise<KeptMessage[] | null>
  /** The person opened this chat, so its last messages are worth keeping. */
  mexericaChatOpened(teamId: string, sessionId: string): void
}
