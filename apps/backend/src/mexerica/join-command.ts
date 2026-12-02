export const privateCliPosix = '"$HOME/.local/share/mexerica/bin/nuphos"'
export const privateCliAvailable = `test -f ${privateCliPosix} && test -x ${privateCliPosix} && test ! -L ${privateCliPosix} && test "$(cd -P "$HOME/.local/share/mexerica/bin" && pwd -P)" = "$(cd -P "$HOME" && pwd -P)/.local/share/mexerica/bin"`

export const cliNotDistributed =
  'Installation by command is not yet available. This requires an already provisioned Mexerica CLI.'

const shellValue = (value: string) => `'${value.replaceAll("'", "'\\''")}'`
const pathOverrides = 'NUPHOS_CLI_CONFIG NUPHOS_AGENT_HOME NUPHOS_LOCAL_RUNTIME_DIR'

export function privateJoinCommand(token: string, apiUrl: string | null): string {
  const api = apiUrl ? `NUPHOS_API_URL=${shellValue(apiUrl)} ` : ''

  return `(${privateCliAvailable} && unset ${pathOverrides} && ${api}NUPHOS_JOIN_TOKEN=${shellValue(token)} ${privateCliPosix} agent)`
}

export function publishedCliInstaller(value: string | undefined): string | undefined {
  const url = typeof value === 'string' ? URL.parse(value) : null

  if (
    !url ||
    url.protocol !== 'https:' ||
    (url.hostname !== 'mexerica.app' && !url.hostname.endsWith('.mexerica.app')) ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return undefined

  return url.href
}

export function installAndJoinCommand(
  token: string,
  apiUrl: string | null,
  installer: string | undefined,
): string | null {
  const url = publishedCliInstaller(installer)

  if (!url) return null
  const api = apiUrl ? `NUPHOS_API_URL=${shellValue(apiUrl)} ` : ''

  return [
    `(set -e; unset NUPHOS_DOWNLOAD_URL NUPHOS_LATEST_URL NUPHOS_VERSION ${pathOverrides}`,
    'tmp=$(mktemp); trap \'rm -f "$tmp"\' EXIT',
    `status=$(curl -q -fsS --globoff --proto '=https' -o "$tmp" -w '%{http_code}' -- ${shellValue(url)})`,
    'test "$status" = 200',
    `${api}NUPHOS_INSTALL_DIR="$HOME/.local/share/mexerica/bin" NUPHOS_JOIN_TOKEN=${shellValue(token)} sh "$tmp")`,
  ].join('; ')
}
