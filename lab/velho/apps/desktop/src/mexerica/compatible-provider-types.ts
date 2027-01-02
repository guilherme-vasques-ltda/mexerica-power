// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type CompatibleProtocol = 'openai-chat' | 'anthropic-messages'

export type CustomProviderSaved = {
  baseUrl: string
  models: string[]
  /**
   * `azure`: an Azure OpenAI resource at `https://<resource>.openai.azure.com`; Codex and OpenCode.
   * `google-cloud`: Antigravity on a Google Cloud project, with this computer's gcloud sign-in.
   */
  type?: 'azure' | 'google-cloud' | CompatibleProtocol
  project?: string
  location?: string
  name?: string
}
