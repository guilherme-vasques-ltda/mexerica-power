const privateNames = new Set([
  '.aws',
  '.azure',
  '.codex',
  '.config',
  '.docker',
  '.gemini',
  '.git',
  '.git-credentials',
  '.gnupg',
  '.kube',
  '.mozilla',
  '.netrc',
  '.nssdb',
  '.password-store',
  '.pki',
  '.pypirc',
  '.ssh',
  '.var',
  '_netrc',
  'auth.json',
  'bravesoftware',
  'chromium',
  'firefox',
  'gcloud',
  'google chrome',
  'k8s-gui',
  'keychain',
  'keychains',
  'keyring',
  'keyrings',
  'opera',
  'opera software',
  'safari',
  'vivaldi',
])
const privatePatterns = [
  /^\.(?:mexerica|nuphos|env)(?:$|[.-])/u,
  /^(?:mexerica|nuphos)(?:$|\.app$|[ .-]dev(?:$|[ .-]))/u,
  /^(?:google-chrome|microsoft-edge)(?:$|-)/u,
  /^\.?(?:credentials|secrets?)(?:$|[._-])/u,
  /^id_(?:rsa|ed25519|ecdsa|dsa)(?:$|[._])/u,
  /\.(?:pem|key|ppk|pfx|p12|kdbx|keychain|keychain-db)$/u,
]
const specialNames = new Set([
  '.claude',
  '.cursorrules',
  '.envrc',
  '.gitattributes',
  '.gitconfig',
  '.gitmodules',
  '.mcp.json',
  '.npmrc',
  '.pi',
  '.pre-commit-config.yaml',
  'agents.md',
  'claude.md',
  'gnumakefile',
  'makefile',
  'package.json',
  'pyproject.toml',
  'setup.py',
])

export function editPath(value: unknown): string[] | null {
  if (typeof value !== 'string' || value.length > 1024 || Buffer.byteLength(value) > 1024)
    return null
  const parts = value.split('/')

  if (parts.length > 20) return null
  const keys: string[] = []

  for (const name of parts) {
    const key = name.normalize('NFKD').toLowerCase().replaceAll(/\p{M}/gu, '')

    if (
      !key ||
      Buffer.byteLength(name) > 255 ||
      /[\\/:*?"<>|~\p{C}\ufffd]/u.test(key) ||
      /^\s|[.\s]$/u.test(key) ||
      /^(?:con|prn|aux|nul|com\d|lpt\d|clock\$|conin\$|conout\$)(?: *\.|$)/u.test(key) ||
      privateNames.has(key) ||
      privatePatterns.some((pattern) => pattern.test(key))
    )
      return null
    keys.push(key)
  }

  return keys
}

export function isWorkspaceEditPathAllowed(path: unknown): boolean {
  return editPath(path) !== null
}

export function specialTarget(parts: string[]) {
  return parts.some((part, i) => {
    const next = parts[i + 1]

    return (
      specialNames.has(part) ||
      /\.(?:sh|bash|zsh|fish|ps1|bat|cmd|dockerfile)$/u.test(part) ||
      /^dockerfile(?:[.-]|$)/u.test(part) ||
      (part === '.github' &&
        (next === 'workflows' || next === 'actions' || next === 'copilot-instructions.md')) ||
      (part === '.vscode' && (next === 'tasks.json' || next === 'settings.json'))
    )
  })
}
