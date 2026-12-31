// A pasted endpoint URL: each CLI appends its own. Matched in the path only, not a host or query.
const ENDPOINT = /^([^/]+\/\/[^/?#]+(?:\/[^/?#]*)*?)\/(?:chat\/completions|responses)\/*$/u

export const endpointBaseUrl = (url: string) => url.replace(ENDPOINT, '$1')
