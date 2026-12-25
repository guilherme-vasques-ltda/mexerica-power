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
  | 'rankagents'
  | 'bling'
  | 'monid'
  | 'clerk'
  | 'trello'

export type OfficialMcpProvider = {
  id: OfficialMcpProviderId
  name: string
  /** The MCP endpoint (RFC 8707 resource); the only address the proxy dials for this provider. */
  resource: string
  /** Where the provider publishes its RFC 9728 protected resource metadata. */
  protectedResourceMetadata: string
  /** Where the provider publishes its RFC 8414 authorization server metadata. */
  authorizationServerMetadata: string
  issuer: string
  authorize: string
  token: string
  register: string
  revoke: string | null
  /** The provider sends `iss` on the authorization response (RFC 9207), so it is required. */
  issInResponse: boolean
  /** What is asked for at sign-in: read access only. */
  scopes: readonly string[]
  /**
   * The provider offers only one broad permission, so its read limit is ours alone: the person
   * accepts that before signing in, and every call stays inside `readTools`.
   */
  broadOnly: boolean
  /**
   * Tools classified as reading data, from the provider's own documentation or contract. Anything
   * else is refused until it is classified here; remote annotations are never trusted for this.
   */
  readTools: ReadonlySet<string>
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
   * The provider keeps a client to the scopes named when it registers, and gives one that names
   * none a default set it does not publish. So the scopes above are sent at registration too.
   */
  registersScopes?: true
  /**
   * The apps already connect this service another way: it is offered only where the server names it,
   * and stays out of the list until then, so nobody sees the service twice.
   */
  namedOnly?: true
  /**
   * A tool that runs what one of its arguments names, another tool or an operation: allowed only
   * for the values in `local`.
   */
  dispatchTool?: { name: string; argument: string; local: ReadonlySet<string> }
}
