export function bundlePath(path: string): boolean {
  const parts = path.split('/')

  return (
    path.length > 0 &&
    path.length <= 512 &&
    !/[\\:]/u.test(path) &&
    !/\p{Cc}/u.test(path) &&
    parts.every((part) => part !== '' && part !== '.' && part !== '..') &&
    !parts.some(
      (part) =>
        /[. ]$/u.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part),
    ) &&
    !parts.some((part) => /^(?:\.env.*|\.git|node_modules)$/iu.test(part)) &&
    !/(?:private.*key|\.(?:zip|tar|tgz|gz|7z|rar|pem|key))$/iu.test(path)
  )
}
