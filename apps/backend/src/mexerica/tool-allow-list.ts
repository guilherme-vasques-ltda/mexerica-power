import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

/** The modules with every definition and handler outside the list dropped. */
export function offeredOnly(
  modules: PreviewToolModule[],
  allowed: ReadonlySet<string>,
): PreviewToolModule[] {
  return modules
    .map((module) => ({
      definitions: module.definitions.filter((definition) =>
        allowed.has(String((definition as { name?: unknown }).name)),
      ),
      handlers: (ctx: Parameters<PreviewToolModule['handlers']>[0]) =>
        Object.fromEntries(
          Object.entries(module.handlers(ctx)).filter(([name]) => allowed.has(name)),
        ),
    }))
    .filter((module) => module.definitions.length > 0)
}
