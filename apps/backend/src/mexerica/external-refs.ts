// A post may name a live object (#6602) as a link only this app can open. A chat outside it
// (Slack, Discord, Lark) shows its label instead, and never the internal address.
const SCHEME = '(?:nuphos|mexerica)://'
const MARKDOWN = new RegExp(`\\[([^[\\]]*)\\]\\(${SCHEME}[^)\\s]*\\)`, 'g')
// The same link once converted for Slack: <address|label>.
const SLACK = new RegExp(`<${SCHEME}[^|>\\s]*\\|([^>]*)>`, 'g')
const BARE = new RegExp(`<?${SCHEME}[\\w/-]*>?`, 'g')

/** Outgoing text with each object link as its label and a bare object address left out. */
export function withoutObjectLinks(text: string): string {
  if (!/(?:nuphos|mexerica):\/\//.test(text)) return text

  return text.replace(MARKDOWN, '$1').replace(SLACK, '$1').replace(BARE, '')
}
