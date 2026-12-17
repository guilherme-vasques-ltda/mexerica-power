import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

function edit(source, pattern, replacement = '') {
  if (!source.includes(pattern)) throw new Error(`Pi reader source no longer matches: ${pattern}`)
  return source.replace(pattern, replacement)
}

function omit(source, start, end) {
  const first = source.indexOf(start)
  const next = source.indexOf(end, first + start.length)

  if (first < 0 || next < 0) throw new Error(`Pi reader source no longer matches: ${start}`)
  return source.slice(0, first) + source.slice(next)
}

function imports(source, ...modules) {
  return modules.reduce((text, module) => {
    const end = ` from "${module}";\n`
    const index = text.indexOf(end)
    const start = text.lastIndexOf('\nimport ', index)
    const line = text.slice(start + 1, index)

    if (index < 0 || !line.startsWith('import ') || line.includes('\n'))
      throw new Error(`Pi reader import no longer matches: ${module}`)
    return text.slice(0, start + 1) + text.slice(index + end.length)
  }, source)
}

export async function narrowReaderSources(root) {
  const dist = path.join(root, 'node_modules/@earendil-works/pi-coding-agent/dist')
  const transforms = {
    'core/tools/find.js'(source) {
      source = imports(
        source,
        'node:readline',
        'child_process',
        'minimatch',
        '../../utils/tools-manager.js',
        './renderers/find.js',
      )
      source = edit(source, 'import { pathExists, resolveToCwd }', 'import { resolveToCwd }')
      source = omit(
        source,
        'const defaultFindOperations',
        'export function createFindToolDefinition',
      )
      source = edit(
        source,
        'const customOps = options?.operations;',
        'const ops = options.operations;',
      )
      source = edit(source, '                let stopChild;\n')
      source = edit(source, '                    stopChild = undefined;\n')
      source = edit(source, '                    stopChild?.();\n')
      source = omit(
        source,
        '                        const ops = customOps',
        '                            if (!(await ops.exists',
      )
      source = omit(
        source,
        '                            return;\n                        }\n                        // Default implementation uses fd.',
        '                    }\n                    catch (e)',
      )
      return edit(source, '        ...findRenderers,\n')
    },
    'core/tools/ls.js'(source) {
      source = imports(source, 'node:fs/promises', './renderers/ls.js')
      source = edit(source, 'import { pathExists, resolveToCwd }', 'import { resolveToCwd }')
      source = omit(source, 'const defaultLsOperations', 'export function createLsToolDefinition')
      source = edit(source, 'options?.operations ?? defaultLsOperations', 'options.operations')
      return edit(source, '        ...lsRenderers,\n')
    },
    'core/tools/read.js'(source) {
      source = imports(source, 'fs', 'fs/promises', '../../utils/mime.js', './renderers/read.js')
      source = omit(source, 'const defaultReadOperations', '/** The image block')
      source = omit(source, '    const autoResizeImages', '    const ops')
      source = edit(source, 'options?.operations ?? defaultReadOperations', 'options.operations')
      source = edit(source, 'resolveReadPathAsync', 'resolveToCwd')
      source = edit(source, 'await resolveReadPathAsync', 'resolveToCwd')
      source = edit(
        source,
        'processImage(buffer, mimeType, {\n                                autoResizeImages,\n                                resizeOptions: ctx?.model?.inputLimits?.images?.resize ?? fallbackResizeOptions,\n                            })',
        'processImage(buffer, mimeType)',
      )
      source = edit(source, 'jpg, png, gif, webp, bmp', 'jpg, png, gif, webp')
      source = edit(
        source,
        " Use bash: sed -n '${startLineDisplay}p' ${path} | head -c ${DEFAULT_MAX_BYTES}",
        '',
      )
      return edit(source, '        ...readRenderers,\n')
    },
    'core/tools/path-utils.js'(source) {
      source = imports(source, 'node:fs', 'node:fs/promises')
      source = omit(source, 'const NARROW_NO_BREAK_SPACE', 'export function resolveToCwd')
      return omit(source, '\nexport function resolveReadPath(', '//# sourceMappingURL')
    },
    'utils/image-process.js'(source) {
      source = imports(source, './image-convert.js', './image-resize.js')
      source = omit(source, '    const pngBytes', 'export async function processImage')
      source = edit(
        source,
        'export async function processImage(bytes, mimeType, options) {\n    const autoResizeImages = options?.autoResizeImages ?? true;',
        '    return null;\n}\nexport async function processImage(bytes, mimeType) {',
      )
      source = omit(
        source,
        '    if (autoResizeImages)',
        '    return {\n        ok: true,\n        data: Buffer.',
      )
      source = edit(
        source,
        '[Image omitted: could not be converted to a supported inline image format.]',
        '[Image omitted: unsupported inline image format.]',
      )
      return edit(source, '        hints,\n', '        hints: [],\n')
    },
    'utils/paths.js'(source) {
      source = imports(source, 'node:fs', 'node:os', './child-process.js')
      source = omit(source, '/**\n * Resolve a path to its canonical', '/** Convert Git Bash')
      source = omit(source, '    if (options.expandTilde', '    if (/^file:')
      source = edit(
        source,
        '    if (/^file:',
        '    if (normalized === "~" || normalized.startsWith("~/") || (process.platform === "win32" && normalized.startsWith("~\\\\"))) {\n        throw new TypeError("Home-relative reader paths are not supported");\n    }\n    if (/^file:',
      )
      return omit(source, 'export function getCwdRelativePath', '//# sourceMappingURL')
    },
  }

  for (const [file, transform] of Object.entries(transforms)) {
    const target = path.join(dist, file)

    await writeFile(target, transform(await readFile(target, 'utf8')))
  }
}
