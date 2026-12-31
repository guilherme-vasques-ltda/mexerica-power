export const sep = '/'
export const delimiter = ':'
export const isAbsolute = (path: string) => path.startsWith('/')
export function normalize(path: string): string {
  const out: string[] = []

  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part === '..' && out.length && out.at(-1) !== '..') out.pop()
    else if (part !== '..' || !isAbsolute(path)) out.push(part)
  }

  return (isAbsolute(path) ? '/' : '') + out.join('/') || '.'
}
export const join = (...parts: string[]) => normalize(parts.filter(Boolean).join('/'))
export const resolve = (...parts: string[]) => {
  let path = ''

  for (const part of parts.toReversed()) {
    path = path ? `${part}/${path}` : part
    if (isAbsolute(path)) break
  }

  return normalize(isAbsolute(path) ? path : `/${path}`)
}
export const basename = (path: string, suffix = '') => {
  const base = path.replace(/\/+$/u, '').split('/').at(-1) ?? ''

  return suffix && base !== suffix && base.endsWith(suffix) ? base.slice(0, -suffix.length) : base
}
export const dirname = (path: string) => {
  const at = path.replace(/\/+$/u, '').lastIndexOf('/')

  if (at < 0) return '.'

  return at === 0 ? '/' : path.slice(0, at)
}
export const extname = (path: string) => /[^.](\.[^.]*)$/u.exec(basename(path))?.[1] ?? ''
export const relative = (from: string, to: string) => {
  const [a, b] = [resolve(from).split('/'), resolve(to).split('/')]

  while (a.length && b.length && a[0] === b[0]) {
    a.shift()
    b.shift()
  }

  return [...a.map(() => '..'), ...b].join('/')
}
export const parse = (path: string) => ({
  root: isAbsolute(path) ? '/' : '',
  dir: dirname(path),
  base: basename(path),
  ext: extname(path),
  name: basename(path, extname(path)),
})
export const posix = {
  sep,
  delimiter,
  isAbsolute,
  normalize,
  join,
  resolve,
  basename,
  dirname,
  extname,
  relative,
  parse,
}
export const win32 = posix
export default { ...posix, posix, win32 }
