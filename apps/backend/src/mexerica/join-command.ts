export const privateCliPosix = '"$HOME/.local/share/mexerica/bin/nuphos"'
export const privateCliAvailable = `test -f ${privateCliPosix} && test -x ${privateCliPosix} && test ! -L ${privateCliPosix} && test "$(cd -P "$HOME/.local/share/mexerica/bin" && pwd -P)" = "$(cd -P "$HOME" && pwd -P)/.local/share/mexerica/bin"`

export const cliNotDistributed =
  'Installation by command is not yet available. This requires an already provisioned Mexerica CLI.'

const shellValue = (value: string) => `'${value.replaceAll("'", "'\\''")}'`

/**
 * The public half of the Mexerica release key, which signs the files that
 * announce a CLI release on the download site, cli/install.sh among them, with
 * `<file>.sig` (ed25519, checked by OpenSSL 3) and `<file>.sshsig` (checked by
 * ssh-keygen where OpenSSL is older or LibreSSL) beside each.
 */
export type ReleaseKey = { pem: readonly string[]; ssh: string }

export const RELEASE_KEY: ReleaseKey = {
  pem: [
    '-----BEGIN PUBLIC KEY-----',
    'MCowBQYDK2VwAyEAiN5D/AbC+Naup838PgMN0bnkoY038wXjff6fi+89zxw=',
    '-----END PUBLIC KEY-----',
  ],
  ssh: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIjeQ/wGwvjWrqfN/D4DDdG55KGNN/MF433+n4vvPc8c',
}

/**
 * Shell commands, joined with `; ` to run under `set -e`, that stop unless the
 * installer downloaded to `file` (in a private directory, where the check writes
 * its files beside it) from `url` carries the release signature made
 * for cli/install.sh. Run before the installer is, so a script written to the
 * download site without the release key never runs.
 */
export function installerSignatureCheck(file: string, url: string, key = RELEASE_KEY): string {
  const fetch = `curl -q -fsS --max-redirs 0 --proto '=https' -o`

  return [
    `{ printf 'mexerica-release:cli/install.sh\\n' && cat ${file}; } > ${file}.signed`,
    [
      `if openssl version 2>/dev/null | grep -Eq '^OpenSSL [3-9]'; then`,
      `${fetch} ${file}.sig -- ${url}.sig;`,
      `printf '%s\\n' ${key.pem.map(shellValue).join(' ')} > ${file}.pem;`,
      `openssl base64 -d -A -in ${file}.sig -out ${file}.sig.bin;`,
      `openssl pkeyutl -verify -pubin -inkey ${file}.pem -rawin -in ${file}.signed -sigfile ${file}.sig.bin >/dev/null;`,
      `else ${fetch} ${file}.sshsig -- ${url}.sshsig;`,
      `printf 'mexerica-release %s\\n' ${shellValue(key.ssh)} > ${file}.allowed;`,
      `ssh-keygen -Y verify -f ${file}.allowed -I mexerica-release -n mexerica-release -s ${file}.sshsig < ${file}.signed >/dev/null;`,
      'fi',
    ].join(' '),
  ].join('; ')
}

/**
 * Dropped before the CLI runs: a server, sign-in, token or folder the machine already has set
 * would win over the ones of this join. The CLI reads each MEXERICA_* name before its NUPHOS_* one.
 */
export const joinOverrides = [
  'MEXERICA_API_URL NUPHOS_API_URL ATLAS_API_URL',
  'MEXERICA_JOIN_TOKEN NUPHOS_JOIN_TOKEN',
  'MEXERICA_CLI_TOKEN NUPHOS_CLI_TOKEN NUPHOS_SESSION_TOKEN',
  'MEXERICA_AGENT_HOME NUPHOS_AGENT_HOME NUPHOS_CLI_CONFIG NUPHOS_LOCAL_RUNTIME_DIR',
  'MEXERICA_DOWNLOAD_URL NUPHOS_DOWNLOAD_URL NUPHOS_LATEST_URL NUPHOS_VERSION NUPHOS_ARCHIVE',
].join(' ')

/**
 * Keeps the agent's service on this join too: a service also gets what the system sets for every
 * session. The CLI writes the names exported here, and the server's, to the service's own file,
 * which wins. It writes none of the others, so a setting of this service alone drops them.
 * Shell commands to run after `unset joinOverrides`.
 */
export const joinServiceEnv = [
  'export MEXERICA_AGENT_HOME="$HOME/.local/share/mexerica/agent" NUPHOS_AGENT_HOME="$HOME/.local/share/mexerica/agent" MEXERICA_DOWNLOAD_URL= NUPHOS_DOWNLOAD_URL=',
  'if command -v systemctl >/dev/null 2>&1; then case "${XDG_CONFIG_HOME:-}" in /*) units=$XDG_CONFIG_HOME;; *) units=$HOME/.config;; esac',
  'units="$units/systemd/user/mexerica-agent.service.d"',
  'mkdir -p "$units"',
  `printf '[Service]\\nUnsetEnvironment=%s\\n' 'ATLAS_API_URL MEXERICA_CLI_TOKEN NUPHOS_CLI_TOKEN NUPHOS_SESSION_TOKEN NUPHOS_CLI_CONFIG NUPHOS_LOCAL_RUNTIME_DIR' > "$units/mexerica-join.conf"`,
  'fi',
].join('; ')

/** The server and code of this join, under both names the CLI reads. */
export function joinEnv(token: string, apiUrl: string | null): string {
  const both = (name: string, value: string) =>
    `MEXERICA_${name}=${shellValue(value)} NUPHOS_${name}=${shellValue(value)}`

  return [...(apiUrl ? [both('API_URL', apiUrl)] : []), both('JOIN_TOKEN', token)].join(' ')
}

export function privateJoinCommand(token: string, apiUrl: string | null): string {
  return `(${privateCliAvailable} && unset ${joinOverrides} && { ${joinServiceEnv}; } && ${joinEnv(token, apiUrl)} ${privateCliPosix} agent)`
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

const addressRefused =
  'Mexerica refused the address of this computer (error 403), which happens with some cloud providers. Nothing was installed. Connect a computer from another provider, or contact support.'

/** Downloads the published installer, checks its signature and runs it with `env` set. */
function installerCommand(
  installer: string | undefined,
  env: string,
  releaseKey: ReleaseKey,
  prepare?: string,
): string | null {
  const url = publishedCliInstaller(installer)

  if (!url) return null

  return [
    `(set -e; unset ${joinOverrides}`,
    // A private directory (mktemp -d is 0700) holds the script and every file its check reads.
    'tmp=$(mktemp -d); trap \'rm -rf "$tmp"\' EXIT',
    `status=$(curl -q -fsS --globoff --proto '=https' -o "$tmp/install.sh" -w '%{http_code}' -- ${shellValue(url)}) || { test "$status" != 403 || echo ${shellValue(addressRefused)} >&2; exit 1; }`,
    'test "$status" = 200',
    installerSignatureCheck('"$tmp/install.sh"', shellValue(url), releaseKey),
    ...(prepare ? [prepare] : []),
    `${env} NUPHOS_INSTALL_DIR="$HOME/.local/share/mexerica/bin" sh "$tmp/install.sh")`,
  ].join('; ')
}

export function installAndJoinCommand(
  token: string,
  apiUrl: string | null,
  installer: string | undefined,
  releaseKey = RELEASE_KEY,
): string | null {
  return installerCommand(installer, joinEnv(token, apiUrl), releaseKey, joinServiceEnv)
}

/** Installs or updates the private CLI without joining, for SSH, which joins on its own after. */
export function installCliCommand(
  installer: string | undefined,
  releaseKey = RELEASE_KEY,
): string | null {
  return installerCommand(installer, 'NUPHOS_JOIN_TOKEN=', releaseKey)
}
