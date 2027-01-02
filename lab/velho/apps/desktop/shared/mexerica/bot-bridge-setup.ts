/** The provider's own page the app may open for setup: a fixed address, never one from input. */
export function botSetupPage(provider: unknown) {
  if (provider === 'grok') return { url: 'https://grok.com/', title: 'Grok' }
  throw new Error('Unknown Bot provider')
}
