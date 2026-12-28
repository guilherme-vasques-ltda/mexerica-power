export type OfficialMcpProviderId =
  | 'titanos'
  | 'otto'
  | 'visor'
  | 'higgsfield'
  | 'helium10'
  | 'junglescout'
  | 'keepa'
  | 'conty'
  | 'himetrica'
  | 'dinzo'
  | 'confluence'
  | 'rankagents'
  | 'bling'
  | 'monid'
  | 'clerk'
  | 'neon'
  | 'trello'
  | 'treg'
  | 'basecamp'
  | 'bitbucket'
  | 'mailchimp'
  | 'monday'
  | 'granola'
  | 'cal'
  | 'tally'
  | 'beehiiv'
  | 'googlesheets'

export type OfficialMcpProvider = {
  id: OfficialMcpProviderId
  name: string
  /** The MCP endpoint (RFC 8707 resource); the only address the proxy dials for this provider. */
  resource: string
  /** The address dialed for the conversation, when it is the resource with a fixed query. */
  endpoint?: string
  /** Where the provider publishes its RFC 9728 protected resource metadata. */
  protectedResourceMetadata: string | null
  /** Where the provider publishes its RFC 8414 authorization server metadata. */
  authorizationServerMetadata: string
  issuer: string
  authorize: string
  token: string
  register: string | null
  revoke: string | null
  /** The provider sends `iss` on the authorization response (RFC 9207), so it is required. */
  issInResponse: boolean
  /** What is asked for at sign-in: read access only, but for Neon, Treg and providers with `writeTools`. */
  scopes: readonly string[]
  /**
   * The provider offers only one broad permission, so its read limit is ours alone: the person
   * accepts that before signing in, and every call stays inside `readTools`.
   */
  broadOnly: boolean
  /**
   * The provider always names the scopes it grants, and reads none as all of them. A grant with
   * other scopes, or none, is discarded, the provider is asked to revoke it, and the account asks
   * to sign in again. Without this, such a grant is only refused, and the account keeps its own.
   */
  exactGrant?: true
  /**
   * Tools classified as reading data, from the provider's own documentation or contract. Anything
   * else is refused until it is classified here; remote annotations are never trusted for this.
   */
  readTools: ReadonlySet<string>
  /**
   * Tools that create or change data, for a provider whose Bots may write. They run under the same
   * approval cards as any other connector tool.
   */
  writeTools?: ReadonlySet<string>
  pilot?: {
    granted: (tool: string, scopes: readonly string[]) => boolean
    accepts?: (tool: string, args: Record<string, unknown>) => boolean
  }
  /**
   * The sign-in lapses on the provider's schedule even while in use, and so does our registered
   * client. The client is checked before each sign-in, and a conversation is told to sign in again
   * instead of losing the tools.
   */
  signInLapses?: true
  /**
   * The provider answers a refresh token repeated right after its rotation with the same new pair,
   * so a renewal whose answer was lost is asked once more and the grant is kept.
   */
  refreshRepeatable?: true
  /** A token answer refused here, such as one that grants more than was asked, is revoked at the provider. */
  revokeRefused?: true
  /**
   * The token response names the person's account at the provider in `sub`: opaque, the same at
   * every sign-in and never given to someone else. Signing the same account in again keeps its Bots.
   */
  namesAccount?: true
  /**
   * The provider returns the browser only to the person's own computer (RFC 8252), so the Desktop
   * app receives that return on 127.0.0.1 and hands it on to our callback. Each sign-in has its
   * own port, and so its own registered client.
   */
  loopback?: true
  /**
   * The apps already connect this service another way: where the server does not offer it, it stays
   * out of the list instead of showing as not turned on, so nobody sees the service twice.
   */
  namedOnly?: true
  /**
   * The provider keeps a client to the scopes named when it registers, and gives one that names
   * none a default set it does not publish. So the scopes above are sent at registration too.
   */
  registersScopes?: true
  /** What a Bot is told after a refused call, when one of our own tools does it instead. */
  refusalHint?: string
  /** Tools that pass only when this argument is given. */
  neededArgument?: Readonly<Record<string, string>>
  /** A meta-tool that runs another tool by name: allowed only for a read tool named in `name`. */
  dispatchTool?: { name: string; argument: string; local: ReadonlySet<string> }
}
