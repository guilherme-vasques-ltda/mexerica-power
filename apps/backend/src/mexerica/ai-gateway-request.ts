/**
 * One POST to the Cloudflare AI Gateway, the only way this server sends it a request: the body is
 * neither logged nor cached by the gateway, and a redirect fails the request, so the token and
 * the body never go past the validated gateway address.
 */
export function gatewayRequest(
  url: string,
  token: string,
  body: string,
  options: { metadata?: Record<string, string>; signal?: AbortSignal; fetch?: typeof fetch } = {},
): Promise<Response> {
  return (options.fetch ?? fetch)(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'cf-aig-authorization': `Bearer ${token}`,
      ...(options.metadata ? { 'cf-aig-metadata': JSON.stringify(options.metadata) } : {}),
      'cf-aig-collect-log-payload': 'false',
      'cf-aig-skip-cache': 'true',
    },
    redirect: 'error',
    body,
    signal: options.signal,
  })
}
