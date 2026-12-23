// The one table of what must never leave in an error report. The package, the server and the
// Desktop each run it against their own pipeline, so a case added here is proven on every side.
// Key-shaped values are built at runtime so no credential-looking literal sits in the source.

export type RedactionCase = {
  name: string
  input: string
  /** Text that must be gone from the output. */
  secrets: string[]
  /** Text that must survive, so the report stays useful. */
  keeps: string[]
}

const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

/** A deterministic fake key: `prefix` and `length` characters drawn from `alphabet`. */
export function fakeKey(prefix: string, length: number, seed: number, alphabet = ALNUM): string {
  const body = Array.from(
    { length },
    (_, i) => alphabet[(i * 7 + seed * 13 + ((i * i) % 11)) % alphabet.length],
  ).join('')

  return `${prefix}${body}`
}

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const B64 = `${ALNUM}+/`

const keys = {
  openai: fakeKey('sk-proj-', 48, 1),
  anthropic: fakeKey('sk-ant-api03-', 40, 2),
  github: fakeKey('ghp_', 36, 3),
  githubPat: fakeKey('github_pat_', 60, 4),
  aws: fakeKey('AKIA', 16, 5, UPPER),
  slack: fakeKey('xoxb-', 32, 6),
  google: fakeKey('AIza', 35, 7),
  gitlab: fakeKey('glpat-', 20, 8),
  shopify: fakeKey('shpat_', 32, 19, '0123456789abcdef'),
  stripe: fakeKey('sk_live_', 24, 9),
  npm: fakeKey('npm_', 36, 10),
  huggingFace: fakeKey('hf_', 34, 11),
  jwt: `${fakeKey('eyJ', 20, 12)}.${fakeKey('eyJ', 30, 13)}.${fakeKey('', 40, 14)}`,
  bearer: fakeKey('', 40, 15),
  basic: fakeKey('', 24, 16),
  pem: fakeKey('', 64, 17, B64),
  password: 'hunter2-Correct-Horse',
  cookie: fakeKey('', 32, 18),
}

export const REDACTION_CASES: RedactionCase[] = [
  {
    name: 'macOS home folder',
    input: 'ENOENT: open /Users/ana.souza/Library/Logs/Mexerica/main.log',
    secrets: ['ana.souza'],
    keeps: ['/Users/', '/Library/Logs/Mexerica/main.log'],
  },
  {
    name: 'macOS home folder in a file URL',
    input: 'at file:///Users/joao/Applications/Mexerica.app/Contents/app.js:10:5',
    secrets: ['joao'],
    keeps: ['/Applications/Mexerica.app/Contents/app.js:10:5'],
  },
  {
    name: 'macOS home folder with a space in the name',
    input: 'cannot read /Users/Maria Clara/Documents/notes.md',
    secrets: ['Maria', 'Clara'],
    keeps: ['/Documents/notes.md'],
  },
  {
    name: 'Linux home folder',
    input: 'spawn /home/carlos/.local/bin/claude EACCES',
    secrets: ['carlos'],
    keeps: ['/home/', '/.local/bin/claude EACCES'],
  },
  {
    name: 'Linux home folder under /var/home',
    input: 'cwd=/var/home/beatriz/projects/app',
    secrets: ['beatriz'],
    keeps: ['/projects/app'],
  },
  {
    name: 'Linux home folder as the whole path',
    input: 'not a git repository: /home/pedro',
    secrets: ['pedro'],
    keeps: ['not a git repository: /home/'],
  },
  {
    name: 'Windows home folder in escaped JSON',
    input: '{"path":"C:\\\\Users\\\\Fernanda\\\\AppData\\\\Roaming\\\\config.json"}',
    secrets: ['Fernanda'],
    keeps: ['AppData', 'config.json'],
  },
  {
    name: 'Windows home folder',
    input: 'at C:\\Users\\Lucas Lima\\Desktop\\x.js:1:1',
    secrets: ['Lucas', 'Lima'],
    keeps: ['Desktop', 'x.js:1:1'],
  },
  {
    name: 'Windows home folder with forward slashes, lower case',
    input: 'open c:/users/rafael/Downloads/file.zip',
    secrets: ['rafael'],
    keeps: ['/Downloads/file.zip'],
  },
  {
    name: 'Windows home folder seen from WSL',
    input: 'ls /mnt/c/Users/julia/Documents',
    secrets: ['julia'],
    keeps: ['/Documents'],
  },
  {
    name: 'user and password in a URL',
    input: `connect failed: postgres://admin:${keys.password}@db.example.com:5432/app`,
    secrets: ['admin', keys.password],
    keeps: ['postgres://', '@db.example.com:5432/app'],
  },
  {
    name: 'key as the user part of a URL',
    input: `git clone https://${keys.github}@github.com/acme/repo.git`,
    secrets: [keys.github],
    keeps: ['https://', '@github.com/acme/repo.git'],
  },
  {
    name: 'sensitive query parameters',
    input:
      'GET https://api.example.com/v1/files?id=42&access_token=abc123def456&api_key=zzz999&page=2',
    secrets: ['abc123def456', 'zzz999'],
    keeps: ['id=42', 'page=2', 'https://api.example.com/v1/files'],
  },
  {
    name: 'signed URL parameters',
    input:
      'https://bucket.s3.amazonaws.com/a.png?X-Amz-Credential=AKIDEXAMPLE%2F2026&X-Amz-Signature=fe5f80f77d5f&X-Amz-Security-Token=IQoJb3JpZ2lu&X-Amz-Expires=300',
    secrets: ['AKIDEXAMPLE', 'fe5f80f77d5f', 'IQoJb3JpZ2lu'],
    keeps: ['X-Amz-Expires=300', 'bucket.s3.amazonaws.com/a.png'],
  },
  {
    name: 'OAuth code, state-free callback and fragment token',
    input:
      'mexerica://oauth?code=4%2F0AfJohXk&client_secret=shh-42 then https://app.example.com/cb#access_token=frag-7788&token_type=bearer',
    secrets: ['4%2F0AfJohXk', 'shh-42', 'frag-7788'],
    keeps: ['mexerica://oauth', 'https://app.example.com/cb'],
  },
  {
    name: 'password, secret, sig and signature parameters',
    input: '/login?user=x&password=p4ss&secret=s3cr&sig=abcd&signature=efgh&lang=pt',
    secrets: ['p4ss', 's3cr', 'abcd', 'efgh'],
    keeps: ['user=x', 'lang=pt'],
  },
  {
    name: 'Authorization header with Bearer',
    input: `request headers: Authorization: Bearer ${keys.bearer}\nAccept: application/json`,
    secrets: [keys.bearer],
    keeps: ['Authorization', 'Accept: application/json'],
  },
  {
    name: 'Authorization header with Basic',
    input: `authorization: Basic ${keys.basic}`,
    secrets: [keys.basic],
    keeps: ['authorization'],
  },
  {
    name: 'Authorization header in JSON',
    input: `{"headers":{"Authorization":"Bearer ${keys.bearer}","x-trace":"t-1"}}`,
    secrets: [keys.bearer],
    keeps: ['"x-trace":"t-1"'],
  },
  {
    name: 'Authorization header in escaped JSON',
    input: `"{\\"authorization\\":\\"Bearer ${keys.bearer}\\"}"`,
    secrets: [keys.bearer],
    keeps: ['authorization'],
  },
  {
    name: 'Proxy-Authorization header',
    input: `Proxy-Authorization: Basic ${keys.basic}`,
    secrets: [keys.basic],
    keeps: ['Proxy-Authorization'],
  },
  {
    name: 'Cookie header',
    input: `Cookie: session=${keys.cookie}; theme=dark\nHost: example.com`,
    secrets: [keys.cookie, 'theme=dark'],
    keeps: ['Cookie', 'Host: example.com'],
  },
  {
    name: 'Set-Cookie header',
    input: `set-cookie: sid=${keys.cookie}; Path=/; HttpOnly`,
    secrets: [keys.cookie],
    keeps: ['set-cookie'],
  },
  {
    name: 'Cookie header in a curl command',
    input: `curl -H 'Cookie: auth=${keys.cookie}' https://example.com`,
    secrets: [keys.cookie],
    keeps: ['curl -H', 'https://example.com'],
  },
  {
    name: 'API key header',
    input: `x-api-key: ${keys.anthropic}`,
    secrets: [keys.anthropic],
    keeps: ['x-api-key'],
  },
  {
    name: 'Bearer token outside a header',
    input: `retrying with Bearer ${keys.bearer} after 401`,
    secrets: [keys.bearer],
    keeps: ['after 401'],
  },
  {
    name: 'password assignment',
    input: `login failed password=${keys.password} user=ana`,
    secrets: [keys.password],
    keeps: ['login failed', 'user=ana'],
  },
  {
    name: 'secret in a dumped object',
    input: `{ client_secret: '${keys.password}', retries: 3 }`,
    secrets: [keys.password],
    keeps: ['retries: 3'],
  },
  ...(
    [
      ['OpenAI key', keys.openai],
      ['Anthropic key', keys.anthropic],
      ['GitHub token', keys.github],
      ['GitHub fine-grained token', keys.githubPat],
      ['AWS access key id', keys.aws],
      ['Slack token', keys.slack],
      ['Google API key', keys.google],
      ['GitLab token', keys.gitlab],
      ['Shopify token', keys.shopify],
      ['Stripe secret key', keys.stripe],
      ['npm token', keys.npm],
      ['Hugging Face token', keys.huggingFace],
      ['JWT', keys.jwt],
    ] as const
  ).map(([name, key]) => ({
    name,
    input: `upstream said: invalid credential ${key} (code 401)`,
    secrets: [key],
    keeps: ['upstream said: invalid credential', '(code 401)'],
  })),
  {
    name: 'private key block',
    input: `key:\n-----BEGIN RSA PRIVATE KEY-----\n${keys.pem}\n${keys.pem}\n-----END RSA PRIVATE KEY-----\nafter`,
    secrets: [keys.pem],
    keeps: ['after'],
  },
  {
    name: 'private key cut off before its end',
    input: `-----BEGIN OPENSSH PRIVATE KEY-----\n${keys.pem}`,
    secrets: [keys.pem],
    keeps: [],
  },
  {
    name: 'several kinds in one stack trace',
    input: `Error: fetch https://bob:${keys.password}@api.example.com/x?token=t0k3n failed\n    at /home/bob/app/index.js:3:7\n    at C:\\Users\\bob\\app\\x.js:1:1`,
    secrets: [keys.password, 't0k3n', '/home/bob', 'Users\\bob'],
    keeps: ['Error: fetch', '/app/index.js:3:7', 'x.js:1:1'],
  },
  {
    name: 'e-mail address in an error message',
    input: 'Sign-in failed for ana.souza+trabalho@exemplo.com.br (code 403)',
    secrets: ['ana.souza+trabalho', 'ana.souza+trabalho@exemplo.com.br'],
    keeps: ['Sign-in failed for', '(code 403)'],
  },
  {
    name: 'e-mail addresses in JSON details and a mailto link',
    input: '{"owner":"Joao.Silva@Empresa.io","to":"mailto:suporte_1@sub.exemplo.org?subject=x"}',
    secrets: ['Joao.Silva@Empresa.io', 'suporte_1@sub.exemplo.org'],
    keeps: ['"owner":', '"to":"mailto:'],
  },
  {
    name: 'e-mail address inside a cause chain line',
    input: 'Caused by: Error: no seat for <maria@exemplo.com>; team 65f1c2a9',
    secrets: ['maria@exemplo.com'],
    keeps: ['Caused by: Error: no seat for <', '>; team 65f1c2a9'],
  },
]

/** Ordinary error text that must come out unchanged. */
export const UNCHANGED_TEXTS: string[] = [
  'Version 0.172.0 on macOS 15.2: 1. open the chat 2. click Send. It froze for 30s.',
  'Request 65f1c2a9e4b0a1d2c3e4f5a6 failed with status 502 after 3 retries.',
  'TypeError: Cannot read properties of undefined (reading "map") at renderList (index.js:12:4)',
  'https://app.example.com/home/settings?tab=general&page=2',
  'max_tokens=4096 input_tokens=120 output_tokens=33',
  'The authorization failed because the session expired.',
  '/usr/lib/node_modules/npm/bin/npm-cli.js',
  'task-runner exited with code 1',
  'installed react@18.2.0 and @scope/tool@1.4.2',
  'decorator @Injectable() on line 4',
]

/** The secrets of `c` that `output` still gives away; empty when nothing leaks. */
export function caseLeaks(c: RedactionCase, output: string): string[] {
  return c.secrets.filter((secret) => output.includes(secret)).map((secret) => `leaks ${secret}`)
}

/** What `output` still gives away, or wrongly lost, for `c`; empty when the case passes. */
export function caseProblems(c: RedactionCase, output: string): string[] {
  return [
    ...caseLeaks(c, output),
    ...c.keeps.filter((kept) => !output.includes(kept)).map((kept) => `lost ${kept}`),
  ]
}
