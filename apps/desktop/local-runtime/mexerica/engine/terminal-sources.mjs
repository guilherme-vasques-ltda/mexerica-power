import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

function replace(source, original, replacement = '') {
  if (!source.includes(original))
    throw new Error(`Pi terminal source no longer matches: ${original}`)
  return source.replace(original, replacement)
}

function section(source, first, next, replacement = '') {
  const start = source.indexOf(first)
  const end = source.indexOf(next, start + 1)
  if (start < 0 || end < 0) throw new Error(`Pi terminal source no longer matches: ${first}`)
  return source.slice(0, start) + replacement + source.slice(end)
}

async function narrowBash(file) {
  let source = await readFile(file, 'utf8')
  source = section(source, 'import { constants }', 'import { Type }')
  source = section(source, 'import { waitForChildProcess }', 'import { OutputAccumulator }')
  source = replace(
    source,
    'import { BASH_UPDATE_THROTTLE_MS, createShellRenderers } from "./renderers/bash.js";\n',
  )
  source = section(
    source,
    '/**\n * Timeout of the local shell backend.',
    'export function createShellToolDefinition',
  )
  source = section(
    source,
    '    const ops =',
    '    return {\n        name: config.name,',
    '    const ops = options.operations;\n',
  )
  source = replace(
    source,
    '    guidelines: ["You can inspect PI_* environment variables for current model and session details."],\n',
  )
  source = replace(source, '    promptGuidelines: bashToolSystemPromptContribution.guidelines,\n')
  source = replace(
    source,
    '        promptGuidelines: exposeSessionEnvironment && config.promptGuidelines ? [...config.promptGuidelines] : undefined,\n',
  )
  source = replace(source, ' If truncated, full output is saved to a temp file.', '')
  source = section(
    source,
    '            const resolvedCommand',
    '            const formatOutput',
    `            const output = new OutputAccumulator();
            const finishOutput = () => {
                output.finish();
                return output.snapshot();
            };
`,
  )
  source = replace(
    source,
    '            try {\n                let exitCode;',
    '            {\n                let exitCode;',
  )
  source = replace(
    source,
    '            finally {\n                clearUpdateTimer();\n            }\n',
  )
  source = section(
    source,
    '                    details = { truncation,',
    '                    const startLine',
    '                    details = { truncation };\n                    const fullOutput = "Full output was not retained.";\n',
  )
  source = replace(
    source,
    'ops.exec(spawnContext.command, spawnContext.cwd, {',
    'ops.exec(command, cwd, {',
  )
  source = replace(
    source,
    '                        onData: handleData,\n',
    '                        onData: (data) => output.append(data),\n',
  )
  source = replace(source, '                        env: spawnContext.env,\n')
  source = section(
    source,
    '                        if (err instanceof ShellTimeoutError',
    '                        throw new Error(appendStatus(text, status));',
  )
  source = section(
    source,
    '                    ...(fullOutput.truncated &&',
    '                    exit_code:',
  )
  source = replace(source, '        ...createShellRenderers(config.prompt),\n')
  source = section(source, '/** Where a snapshot', 'const bashToolConfig')
  await writeFile(file, source)
}

async function narrowPowerShell(file) {
  let source = await readFile(file, 'utf8')
  source = section(
    source,
    'import { win32 }',
    'import { wrapToolDefinition }',
    'import { createShellToolDefinition } from "./bash.js";\n',
  )
  source = section(
    source,
    'const UTF8_OUTPUT_PREFIX',
    'export const powershellToolSystemPromptContribution',
  )
  source = section(
    source,
    'export function createLocalPowerShellOperations',
    'const powershellToolConfig',
  )
  source = replace(
    source,
    '    guidelines: ["You can inspect PI_* environment variables for current model and session details."],\n',
  )
  source = replace(
    source,
    '    promptGuidelines: powershellToolSystemPromptContribution.guidelines,\n',
  )
  source = replace(
    source,
    '    return createShellToolDefinition(cwd, powershellToolConfig, {\n        ...options,\n        operations: options?.operations ?? createLocalPowerShellOperations(),\n    });',
    '    return createShellToolDefinition(cwd, powershellToolConfig, options);',
  )
  await writeFile(file, source)
}

async function narrowAccumulator(file) {
  let source = await readFile(file, 'utf8')
  source = section(source, 'import { open }', 'import { DEFAULT_MAX_BYTES')
  source = replace(source, '    tempFilePrefix;\n')
  source = replace(source, '    rawChunks = [];\n')
  source = replace(source, '    totalRawBytes = 0;\n')
  source = replace(source, '    tempFile;\n')
  source = replace(source, '        this.tempFilePrefix = options.tempFilePrefix ?? "pi-output";\n')
  source = replace(source, '        this.totalRawBytes += data.length;\n')
  source = section(source, '        if (this.tempFile ||', '    }\n    finish()')
  source = section(source, '        if (this.shouldUseTempFile', '    }\n    snapshot(')
  source = replace(source, '    snapshot(options = {}) {', '    snapshot() {')
  source = section(
    source,
    '        if (options.persistIfTruncated',
    '    getLastLineBytes()',
    '        return { content: truncation.content, truncation };\n    }\n    async readFullOutput(maxBytes) {\n        return this.readRetainedOutput(maxBytes);\n    }\n',
  )
  source = section(source, '    shouldUseTempFile()', '}\n//# sourceMappingURL')
  await writeFile(file, source)
}

export async function narrowTerminalSources(root) {
  const tools = path.join(root, 'node_modules/@earendil-works/pi-coding-agent/dist/core/tools')
  await narrowBash(path.join(tools, 'bash.js'))
  await narrowPowerShell(path.join(tools, 'powershell.js'))
  await narrowAccumulator(path.join(tools, 'output-accumulator.js'))
}
