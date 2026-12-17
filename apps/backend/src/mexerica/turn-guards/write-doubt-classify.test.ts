import { describe, expect, test } from 'bun:test'

import {
  canReadVerifyDoubt,
  classifyPermissionTool,
  classifyToolUpdate,
  fingerprintToolInput,
  isIndeterminateConnectorOutput,
  isReadOnlyTool,
  summarizeRedactedArgs,
} from './write-doubt-classify'

describe('write-doubt classification', () => {
  test('classifies read-only native and nuphos tools accurately', () => {
    for (const tool of ['Read', 'Glob', 'Grep', 'LS', 'TodoRead', 'WebSearch', 'ToolSearch']) {
      expect(isReadOnlyTool({ canonicalTool: tool })).toBe(true)
    }
    for (const tool of ['channel_read', 'berga_overview', 'berga_directory', 'list_credentials']) {
      expect(isReadOnlyTool({ canonicalTool: tool })).toBe(true)
    }
    expect(isReadOnlyTool({ canonicalTool: 'select:mcp__x__y', title: 'select:mcp__x__y' })).toBe(
      true,
    )
    expect(isReadOnlyTool({ canonicalTool: 'nuphos_tool', rawInput: {} })).toBe(true)
    expect(isReadOnlyTool({ canonicalTool: 'custom_reader', toolKind: 'read' })).toBe(true)
    expect(isReadOnlyTool({ canonicalTool: 'composio_get', tags: ['readOnlyHint'] })).toBe(true)
  })

  test('fails closed to write for mutators, unknown MCP tools, and fetch/other kinds', () => {
    for (const tool of [
      'Bash',
      'Edit',
      'Write',
      'WebFetch',
      'local_exec',
      'local_terminal',
      'local_cua',
      'local_browser',
      'channel_post',
      'plugin_propose',
      'plugin_local_finish',
      'mcp__unknown__action',
    ]) {
      expect(isReadOnlyTool({ canonicalTool: tool })).toBe(false)
    }
    expect(isReadOnlyTool({ canonicalTool: 'Bash', toolKind: 'read' })).toBe(false)
    expect(isReadOnlyTool({ canonicalTool: 'custom', toolKind: 'other' })).toBe(false)
    expect(isReadOnlyTool({ canonicalTool: 'composio_act', tags: ['updateHint'] })).toBe(false)
  })

  test('normalizes ACP tool updates and permission requests identically', () => {
    const fromUpdate = classifyToolUpdate({
      title: 'mcp__nuphos-tools__channel_post',
      mcpToolId: 'mcp__nuphos-tools__channel_post',
      toolKind: 'other',
      rawInput: { channelId: 'c1', text: 'hello' },
    })
    const fromPermission = classifyPermissionTool({
      toolCallId: 'call-1',
      title: 'mcp__nuphos-tools__channel_post',
      toolKind: 'other',
      rawInput: { channelId: 'c1', text: 'hello' },
    })

    expect(fromUpdate.canonicalTool).toBe('channel_post')
    expect(fromPermission.canonicalTool).toBe('channel_post')
    expect(fromUpdate.isReadOnly).toBe(false)
    expect(fromPermission.isReadOnly).toBe(false)
    expect(fromUpdate.inputHash).toBe(fromPermission.inputHash)
  })

  test('redacts sensitive keys, strips controls, bounds depth and length', () => {
    const summary = summarizeRedactedArgs({
      command: 'curl https://api.test',
      apiKey: 'dummy-value-1',
      authorization: 'Bearer dummy-auth-value',
      nested: { password: 'pw', safe: 'ok\n\tline' },
    })

    expect(summary).toContain('[redacted]')
    expect(summary).not.toContain('dummy-value-1')
    expect(summary).not.toContain('dummy-auth-value')
    expect(summary).not.toContain('"pw"')
    expect(summary.length).toBeLessThanOrEqual(400)

    let deep: Record<string, unknown> = { leaf: 'x' }

    for (let i = 0; i < 40; i++) deep = { child: deep }
    expect(fingerprintToolInput(deep)).toHaveLength(16)
    expect(summarizeRedactedArgs(deep)).toContain('[truncated]')
  })

  test('detects indeterminate connector outputs', () => {
    expect(
      isIndeterminateConnectorOutput({
        structuredContent: {
          connectorDiagnostic: { category: 'outcome_unknown', appName: 'Slack' },
        },
      }),
    ).toBe(true)
    expect(isIndeterminateConnectorOutput({ code: 'composio_outcome_unknown' })).toBe(true)
    expect(
      isIndeterminateConnectorOutput({
        content: [{ type: 'text', text: '{"connectorDiagnostic":{"category":"outcome_unknown"}}' }],
      }),
    ).toBe(true)
    expect(isIndeterminateConnectorOutput({ ok: true })).toBe(false)
  })

  test('normalizes real claude-agent-acp _meta.claudeCode.toolName and knownTool.acpToolName', () => {
    const bash = classifyPermissionTool({
      toolCallId: 'c-bash',
      title: 'git push origin main',
      toolKind: 'execute',
      rawInput: { command: 'git push origin main' },
      _meta: { claudeCode: { toolName: 'Bash' } },
    })
    const edit = classifyPermissionTool({
      toolCallId: 'c-edit',
      title: 'Edit `src/a.ts`',
      metaToolName: 'Edit',
      toolKind: 'edit',
      rawInput: { file_path: 'src/a.ts' },
    })
    const knownEdit = classifyPermissionTool(
      { toolCallId: 'c-edit-2', title: 'Edit `src/b.ts`', rawInput: { file_path: 'src/b.ts' } },
      { acpToolName: 'Edit' },
    )

    expect(bash.canonicalTool).toBe('Bash')
    expect(edit.canonicalTool).toBe('Edit')
    expect(knownEdit.canonicalTool).toBe('Edit')
    expect(bash.isReadOnly).toBe(false)
    expect(edit.isReadOnly).toBe(false)
  })

  test('redacts inline Bearer tokens, URL creds, CLI flags, and env vars in commands', () => {
    const summary = summarizeRedactedArgs({
      command:
        'API_KEY=secret_val_123 GITHUB_TOKEN="ghp_tok456" curl -H "Authorization: Bearer tok_live_xyz789" -H "X-Api-Key: hdr_key_55" -H "Authorization: Basic dXNlcjpwYXNz" --token cli_tok https://svc:pw99@api.example/x https://ghp_urltok@github.com/org/repo',
    })

    expect(summary).not.toContain('secret_val_123')
    expect(summary).not.toContain('ghp_tok456')
    expect(summary).not.toContain('tok_live_xyz789')
    expect(summary).not.toContain('hdr_key_55')
    expect(summary).not.toContain('dXNlcjpwYXNz')
    expect(summary).not.toContain('pw99')
    expect(summary).not.toContain('ghp_urltok')
    expect(summary).not.toContain('cli_tok')
    expect(summary).toContain('[redacted]')
  })

  test('redacts scheme auth headers, quoted Digest, Proxy-Auth, full URL userinfo, curl -u, mysql -p, and Cookie', () => {
    const authToken = summarizeRedactedArgs({
      command: 'curl -H "Authorization: token ghp_abcdefSECRET123" https://api.example',
    })
    const authDigest = summarizeRedactedArgs({
      command:
        'curl -H \'Authorization: Digest username="u", realm="r", response="DIGESTRESP2"\' https://api.example',
    })
    const authEscapedDigest = summarizeRedactedArgs({
      payload:
        '{"hdr":"Authorization: Digest username=\\"u\\", realm=\\"r\\", response=\\"DIGESTRESP3\\""}',
    })
    const authApiKey = summarizeRedactedArgs({
      command: 'curl -H "Authorization: ApiKey SECRET999" https://api.example',
    })
    const proxyAuth = summarizeRedactedArgs({
      command: 'curl -H "Proxy-Authorization: Basic cHJveHlQdzE=" https://api.example',
    })

    expect(authToken).not.toContain('ghp_abcdefSECRET123')
    expect(authToken).toContain('Authorization: [redacted]')
    expect(authDigest).not.toContain('DIGESTRESP2')
    expect(authDigest).not.toContain('realm="r"')
    expect(authDigest).toContain('Authorization: [redacted]')
    expect(authEscapedDigest).not.toContain('DIGESTRESP3')
    expect(authEscapedDigest).toContain('Authorization: [redacted]')
    expect(authApiKey).not.toContain('SECRET999')
    expect(authApiKey).toContain('Authorization: [redacted]')
    expect(proxyAuth).not.toContain('cHJveHlQdzE=')
    expect(proxyAuth).toContain('Proxy-Authorization: [redacted]')

    const longUser = 'u'.repeat(80)
    const urlCreds = summarizeRedactedArgs({
      command: `git clone https://ghp_TOKUSER:x-oauth-basic@github.com/o/r && psql postgres://${longUser}:LONGPW99@db.internal/app && REDIS_URL=redis://:rdspw88@cache.internal`,
    })

    expect(urlCreds).not.toContain('ghp_TOKUSER')
    expect(urlCreds).not.toContain('x-oauth-basic')
    expect(urlCreds).not.toContain('LONGPW99')
    expect(urlCreds).not.toContain('rdspw88')
    expect(urlCreds).toContain('https://[redacted]@github.com/o/r')
    expect(urlCreds).toContain('postgres://[redacted]@db.internal/app')
    expect(urlCreds).toContain('redis://[redacted]@cache.internal')

    const cliCreds = summarizeRedactedArgs({
      command:
        'curl -u apiuser:apipw55 -uuserns:nospacepw77 -u\'admin:hunter2\' -u"adm2:pw3" --user "u2:pw22" -H "Cookie: sid=sess_secret_42; csrf=tok" https://api.example && mysql -uroot -pMysqlSecret44 appdb',
    })

    expect(cliCreds).not.toContain('apipw55')
    expect(cliCreds).not.toContain('nospacepw77')
    expect(cliCreds).not.toContain('hunter2')
    expect(cliCreds).not.toContain('adm2')
    expect(cliCreds).not.toContain('pw3')
    expect(cliCreds).not.toContain('pw22')
    expect(cliCreds).not.toContain('sess_secret_42')
    expect(cliCreds).not.toContain('MysqlSecret44')
    expect(cliCreds).toContain('curl -u [redacted]')
    expect(cliCreds).toContain('-u[redacted]')
    expect(cliCreds).toContain('--user [redacted]')
    expect(cliCreds).toContain('Cookie: [redacted]')
    expect(cliCreds).toContain('-p[redacted]')
    expect(cliCreds).toContain('https://api.example')

    // Quoted auth header preserves trailing URL for distinct fingerprinting, while unquoted still runs to EOL.
    const deleteA = { command: 'curl -X DELETE -H "Authorization: Bearer tok" https://api/x/123' }
    const deleteB = { command: 'curl -X DELETE -H "Authorization: Bearer tok" https://api/x/999' }

    expect(summarizeRedactedArgs(deleteA)).toContain('https://api/x/123')
    expect(fingerprintToolInput(deleteA)).not.toBe(fingerprintToolInput(deleteB))

    // Password containing @ cuts at last @; ls -u file stays untouched.
    const atPass = summarizeRedactedArgs({ command: 'curl https://user:p@ss@host/path' })

    expect(atPass).not.toContain('p@ss')
    expect(atPass).toContain('https://[redacted]@host/path')
    expect(summarizeRedactedArgs({ command: 'ls -u file' })).toContain('ls -u file')
  })

  test('redacts JSON-style quoted secrets, escaped quotes in -u, and argv flag-value pairs', () => {
    const jsonCmd = summarizeRedactedArgs({
      command: 'curl -d \'{"password":"jpw24"}\' https://t',
    })
    const escapedJson = summarizeRedactedArgs({
      command: 'curl -d "{\\"Authorization\\": \\"Basic jw25\\"}" https://t',
    })
    const escapedFlag = summarizeRedactedArgs({
      command: 'curl -u "user:p\\"ss19" https://t',
    })
    const argvCmd = summarizeRedactedArgs({
      args: [
        'curl',
        '-u',
        'user:argvpw16',
        'https://t',
        'mysql',
        '--password',
        'argvpw17',
        '-p',
        'argvpw18',
      ],
    })
    const mkdirSafe = summarizeRedactedArgs({ args: ['mkdir', '-p', 'dir/sub'] })
    const lsSafe = summarizeRedactedArgs({ args: ['ls', '-u', 'file.txt'] })

    expect(jsonCmd).not.toContain('jpw24')
    expect(jsonCmd).toContain('[redacted]')
    expect(jsonCmd).toContain('https://t')

    expect(escapedJson).not.toContain('jw25')
    expect(escapedJson).toContain('[redacted]')
    expect(escapedJson).toContain('https://t')

    expect(escapedFlag).not.toContain('ss19')
    expect(escapedFlag).toContain('-u [redacted]')
    expect(escapedFlag).toContain('https://t')

    expect(argvCmd).not.toContain('argvpw16')
    expect(argvCmd).not.toContain('argvpw17')
    expect(argvCmd).not.toContain('argvpw18')
    expect(argvCmd).toContain('[redacted]')
    expect(argvCmd).toContain('https://t')

    expect(mkdirSafe).toContain('dir/sub')
    expect(lsSafe).toContain('file.txt')
  })

  test('redacts >512-char & numeric JSON secrets, YAML k:v, PEM blocks, sshpass, and Write/Edit file bodies', () => {
    const longJwt = `${'a'.repeat(300)}.${'b'.repeat(300)}.sig99`
    const longDq = summarizeRedactedArgs({ command: `curl -d '{"token":"${longJwt}"}' https://t` })
    const longEsc = summarizeRedactedArgs({
      command: `curl -d "{\\"access_token\\":\\"${longJwt}\\"}" https://t`,
    })
    const longSq = summarizeRedactedArgs({ command: `python -c "{'password':'${longJwt}'}"` })
    const unclosed = summarizeRedactedArgs({ command: `{"access_token":"${'Z'.repeat(600)}` })
    const numSecret = summarizeRedactedArgs({ command: '{"password":123456789}' })

    for (const s of [longDq, longEsc, longSq]) {
      expect(s).not.toContain('sig99')
      expect(s).not.toContain('bbbb')
      expect(s).toContain('[redacted]')
    }
    expect(longDq).toContain('https://t')
    expect(unclosed).not.toContain('ZZZZ')
    expect(unclosed).toContain('[redacted]')
    expect(numSecret).not.toContain('123456789')
    expect(numSecret).toContain('[redacted]')

    const yamlCmd = summarizeRedactedArgs({
      command: 'cat <<EOF\npassword: pss52\napi_key: k52\nEOF\ncurl https://t',
    })
    const yamlPunctuation = summarizeRedactedArgs({
      command:
        'printf \'db:\n  password: Tr0ub,4dor"end\' > config.yml\necho "token: abc\\"LEAKQ"\nflow={password: flowpw1, ok: 1}',
    })
    const yamlBlocks = summarizeRedactedArgs({
      command:
        'password: |\n  block_secret_1\n  block_secret_2\napi_token: >-\n  folded_secret_3\ncredentials:\n  nested_key: nest_pw_4\n  nested_pw: nest_pw_5\npublic: keep_visible',
    })
    const argvSshpass = summarizeRedactedArgs({
      args: ['sshpass', '-p', 'sshpw45', 'ssh', 'user@host'],
    })
    const argvJoinedPass = summarizeRedactedArgs({
      args: ['mysql', '-u', 'root', '-pS3cret', 'db', '&&', 'sshpass', '-pSsh99', 'ssh', 'host'],
    })
    const yamlAfterNonSensitive = summarizeRedactedArgs({
      command: [
        '{user: bob, password: hunter2}',
        'creds: {user: bob, password: hunter2}',
        'flow={host: db, token: tkSECRET}',
        'kubectl patch -p "{spec: {user: x, password: pwSECRET}}"',
        'db: {password: first, host: h}',
      ].join('\n'),
    })
    const yamlSeqBlocks = summarizeRedactedArgs({
      command: [
        'cat <<EOF',
        'users:',
        '  - token: |',
        '      ghp_Pr0dS3cretValue',
        '  - password: >-',
        '      Pr0dS3cret!',
        '  - name: public_name',
        'EOF',
      ].join('\n'),
    })
    const yamlDotted = summarizeRedactedArgs({
      command: [
        'spring.datasource.password: Pr0dS3cret',
        'cfg: {spring.datasource.secret: DotSecret9, host: db}',
        'curl -d "spring.datasource.token: DotTok77" https://ok',
      ].join('\n'),
    })
    const yamlSingleQuoteEsc = summarizeRedactedArgs({
      command: [
        "{password: 'it''s-Pr0dS3cret', user: x}",
        "password: 'line''s-Secret99'",
        '[password: brkSecret, ok: 1]',
      ].join('\n'),
    })
    const yamlListsAndContinuations = summarizeRedactedArgs({
      command: [
        'api_keys:\n- IndentlessA1\n- IndentlessB2\nhost: h',
        'password: first\n  ContinuedU21\nok: 1',
        '{api_keys: [FlowA3, FlowB4], ok: 1}',
      ].join('\n'),
    })
    const jsonComposites = summarizeRedactedArgs({
      command: [
        'curl -d \'{"api_keys": ["sk-live-JsonLeak1"]}\' https://api.x/v1',
        '{"credentials": {"u": "admin", "p": "JsonLeak2"}}',
        '{\\"secret\\": [\\"JsonLeak3\\"]}',
        '--from-literal=\'{"token": ["JsonLeak4"]}\'',
      ].join('\n'),
    })
    const multiLineComposites = summarizeRedactedArgs({
      command: [
        'cat > creds.json <<EOF\n{\n  "api_keys": [\n    "sk-live-PrettyLeakA",\n    "sk-live-PrettyLeakB"\n  ]\n}\nEOF',
        "{body: JSON.stringify({secrets:['BodyLeakD'], credentials:{pw:'BodyLeakE'}}, null, 2)}",
        'db: {password: [YamlFlowP,\n  YamlFlowQ], host: keep}',
        '{"password":\n  "NlLeak"}',
        'password: [TopA,\nTopB]\nhost: keep',
      ].join('\n'),
    })
    const assignComposites = summarizeRedactedArgs({
      command: [
        'API_KEYS = ["AssignA", "AssignB"]\nhost: keep',
        "const secrets = { prod: 'AssignC', dev: 'AssignD' }\nhost: keep",
        'SECRET_TOKENS=(AssignE AssignF)\nhost: keep',
        "client(api_key=['AssignLeak'])\nhost: keep",
      ].join('\n'),
    })
    const pemFull = summarizeRedactedArgs({
      command:
        'printf "-----BEGIN OPENSSH PRIVATE KEY-----\\nb3BlbnNzaC1rZXktdjEA\\n-----END OPENSSH PRIVATE KEY-----\\n" > k',
    })
    const pemTrunc = summarizeRedactedArgs({
      command: '-----BEGIN RSA PRIVATE KEY----- MIIEowIBAAKCAQEASECRET',
    })
    const sshpassCmd = summarizeRedactedArgs({ command: 'sshpass -p sshpw44 ssh u@host' })

    expect(yamlCmd).not.toContain('pss52')
    expect(yamlCmd).not.toContain('k52')
    expect(yamlCmd).toContain('https://t')

    expect(yamlPunctuation).not.toContain('Tr0ub')
    expect(yamlPunctuation).not.toContain('4dor')
    expect(yamlPunctuation).not.toContain('LEAKQ')
    expect(yamlPunctuation).not.toContain('flowpw1')
    expect(yamlPunctuation).toContain('ok: 1')

    expect(yamlBlocks).not.toContain('block_secret_1')
    expect(yamlBlocks).not.toContain('block_secret_2')
    expect(yamlBlocks).not.toContain('folded_secret_3')
    expect(yamlBlocks).not.toContain('nest_pw_4')
    expect(yamlBlocks).not.toContain('nest_pw_5')
    expect(yamlBlocks).toContain('public: keep_visible')

    expect(argvSshpass).not.toContain('sshpw45')
    expect(argvSshpass).toContain('[redacted]')
    expect(argvJoinedPass).not.toContain('S3cret')
    expect(argvJoinedPass).not.toContain('Ssh99')
    expect(argvJoinedPass).toContain('-p[redacted]')

    expect(yamlAfterNonSensitive).not.toContain('hunter2')
    expect(yamlAfterNonSensitive).not.toContain('tkSECRET')
    expect(yamlAfterNonSensitive).not.toContain('pwSECRET')
    expect(yamlAfterNonSensitive).not.toContain('first')
    expect(yamlAfterNonSensitive).toContain('user: bob')
    expect(yamlAfterNonSensitive).toContain('host: db')
    expect(yamlAfterNonSensitive).toContain('host: h')

    expect(yamlSeqBlocks).not.toContain('ghp_Pr0dS3cretValue')
    expect(yamlSeqBlocks).not.toContain('Pr0dS3cret!')
    expect(yamlSeqBlocks).toContain('name: public_name')

    expect(yamlDotted).not.toContain('Pr0dS3cret')
    expect(yamlDotted).not.toContain('DotSecret9')
    expect(yamlDotted).not.toContain('DotTok77')
    expect(yamlDotted).toContain('host: db')
    expect(yamlDotted).toContain('https://ok')

    expect(yamlSingleQuoteEsc).not.toContain("it''s")
    expect(yamlSingleQuoteEsc).not.toContain('Pr0dS3cret')
    expect(yamlSingleQuoteEsc).not.toContain('Secret99')
    expect(yamlSingleQuoteEsc).not.toContain('brkSecret')
    expect(yamlSingleQuoteEsc).toContain('user: x')
    expect(yamlSingleQuoteEsc).toContain('ok: 1')

    expect(yamlListsAndContinuations).not.toContain('IndentlessA1')
    expect(yamlListsAndContinuations).not.toContain('IndentlessB2')
    expect(yamlListsAndContinuations).not.toContain('first')
    expect(yamlListsAndContinuations).not.toContain('ContinuedU21')
    expect(yamlListsAndContinuations).not.toContain('FlowA3')
    expect(yamlListsAndContinuations).not.toContain('FlowB4')
    expect(yamlListsAndContinuations).toContain('host: h')
    expect(yamlListsAndContinuations).toContain('ok: 1')
    expect(yamlListsAndContinuations).toContain('api_keys: [redacted], ok: 1}')

    expect(jsonComposites).not.toContain('JsonLeak1')
    expect(jsonComposites).not.toContain('JsonLeak2')
    expect(jsonComposites).not.toContain('JsonLeak3')
    expect(jsonComposites).not.toContain('JsonLeak4')
    expect(jsonComposites).toContain('https://api.x/v1')

    expect(multiLineComposites).not.toContain('PrettyLeakA')
    expect(multiLineComposites).not.toContain('PrettyLeakB')
    expect(multiLineComposites).not.toContain('BodyLeakD')
    expect(multiLineComposites).not.toContain('BodyLeakE')
    expect(multiLineComposites).not.toContain('YamlFlowP')
    expect(multiLineComposites).not.toContain('YamlFlowQ')
    expect(multiLineComposites).not.toContain('NlLeak')
    expect(multiLineComposites).not.toContain('TopA')
    expect(multiLineComposites).not.toContain('TopB')
    expect(multiLineComposites).toContain('host: keep')

    expect(assignComposites).not.toContain('AssignA')
    expect(assignComposites).not.toContain('AssignB')
    expect(assignComposites).not.toContain('AssignC')
    expect(assignComposites).not.toContain('AssignD')
    expect(assignComposites).not.toContain('AssignE')
    expect(assignComposites).not.toContain('AssignF')
    expect(assignComposites).not.toContain('AssignLeak')
    expect(assignComposites).toContain('client(api_key=[redacted])')
    expect(assignComposites.split('host: keep')).toHaveLength(5)
    expect(pemFull).not.toContain('b3BlbnNzaC1rZXktdjEA')
    expect(pemFull).toContain('[redacted private key]')
    expect(pemTrunc).not.toContain('MIIEowIBAAKCAQEASECRET')
    expect(pemTrunc).toContain('[redacted private key]')
    expect(sshpassCmd).not.toContain('sshpw44')
    expect(sshpassCmd).toContain('[redacted]')

    const writeBody = summarizeRedactedArgs({
      file_path: '/home/u/.ssh/id_rsa',
      content: '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEA',
    })
    const editBody = summarizeRedactedArgs({
      file_path: 'src/cfg.yaml',
      edits: [{ old_string: 'password: old1', new_string: 'password: new2' }],
      new_source: 'secret_body_val',
    })

    expect(writeBody).toContain('/home/u/.ssh/id_rsa')
    expect(writeBody).not.toContain('b3BlbnNzaC1rZXktdjEA')
    expect(writeBody).toContain('sha256:')
    expect(editBody).toContain('src/cfg.yaml')
    expect(editBody).not.toContain('old1')
    expect(editBody).not.toContain('new2')
    expect(editBody).not.toContain('secret_body_val')
    expect(editBody).toContain('sha256:')
  })

  test('scopes verification reads and excludes ask_user and schema checks', () => {
    const ask = classifyToolUpdate({ title: 'ask_user', rawInput: { question: 'ok?' } })
    const search = classifyToolUpdate({ title: 'ToolSearch', rawInput: { query: 'slack' } })
    const read = classifyToolUpdate({
      title: 'Read `a.ts`',
      acpCall: { started: true, tool: 'Read' },
      rawInput: { file_path: 'a.ts' },
    })

    expect(ask.isReadOnly).toBe(true)
    expect(ask.isVerificationRead).toBe(false)
    expect(search.isVerificationRead).toBe(false)
    expect(read.isVerificationRead).toBe(true)

    expect(canReadVerifyDoubt('Read', 'Edit')).toBe(true)
    expect(canReadVerifyDoubt('Read', 'Bash')).toBe(true)
    expect(canReadVerifyDoubt('Read', 'channel_post')).toBe(false)
    expect(canReadVerifyDoubt('Read', 'mcp__slack__post_message')).toBe(false)
    expect(canReadVerifyDoubt('channel_read', 'channel_post')).toBe(true)
    expect(canReadVerifyDoubt('channel_read', 'Edit')).toBe(false)
    expect(canReadVerifyDoubt('mcp__slack__list_channels', 'mcp__slack__post_message')).toBe(true)
    expect(canReadVerifyDoubt('mcp__slack__list_channels', 'mcp__github__create_issue')).toBe(false)
    expect(canReadVerifyDoubt('ask_user', 'Bash')).toBe(false)
  })
})
