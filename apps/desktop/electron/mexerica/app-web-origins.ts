// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { DEFAULT_WEB_BASE_URL } from '../../src/mexerica/product-urls.ts'
import { apiUrl, DEFAULT_API_URL } from '../api-endpoint.ts'
import { ALLOWED_WEB_HOSTS, WEB_BASE_URL } from '../web-base-url.ts'

/**
 * Every web origin the app itself uses: its API, where sign-in starts, and its web portal, where
 * passkeys and the account live, each as configured and as shipped, plus the portal aliases a
 * link into the app may carry.
 */
export function appWebOrigins(): string[] {
  const portalScheme = new URL(WEB_BASE_URL).protocol

  return [
    apiUrl(),
    DEFAULT_API_URL,
    WEB_BASE_URL,
    DEFAULT_WEB_BASE_URL,
    ...[...ALLOWED_WEB_HOSTS].flatMap((host) => [`${portalScheme}//${host}`, `https://${host}`]),
  ]
}
