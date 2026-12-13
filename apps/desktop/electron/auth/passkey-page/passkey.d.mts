export const LANGUAGES: string[]
export function pickLanguage(tag: string | undefined): string
export function copyFor(
  tag: string | undefined,
): Record<'title' | 'go' | 'ask' | 'done' | 'failed' | 'invalid' | 'unsupported', string>
export function parseRequest(hash: string): {
  mode: 'get' | 'create'
  options: Record<string, unknown> & { challenge: string }
  redirect: string
  state: string
} | null
export function toBrowserOptions(mode: 'get' | 'create', json: any): any
export function credentialToJson(credential: any): any
export function returnUrl(
  request: { redirect: string; state: string },
  credentialJson: unknown,
): string
export function start(doc: any, win: any): void
