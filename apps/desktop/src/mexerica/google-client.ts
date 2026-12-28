/** The team's own Google OAuth client, and whether members can connect through Composio without one. */
export type TeamGoogleClient = {
  clientId: string | null
  composio: boolean
  directOAuth?: boolean
  redirectUris?: string[]
}
