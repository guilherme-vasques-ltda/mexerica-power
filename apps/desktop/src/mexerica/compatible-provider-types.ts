// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type CompatibleProtocol = 'openai-chat' | 'anthropic-messages'

export type CustomProviderSaved = {
  baseUrl: string
  models: string[]
  type?: 'azure' | CompatibleProtocol
  name?: string
}
