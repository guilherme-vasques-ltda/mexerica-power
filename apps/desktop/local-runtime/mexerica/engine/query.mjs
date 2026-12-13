// The bridge accepts only the chat endpoints. Neither needs nested query parameters.
export function stringifyQuery(query) {
  const values = new URLSearchParams(query)
  if (values.size === 0) return ''
  if (values.size === 1 && values.get('beta') === 'true') return values.toString()

  throw new Error('Unsupported engine query')
}
