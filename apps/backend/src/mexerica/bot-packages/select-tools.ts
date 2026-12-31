import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

export function selectTools(module: PreviewToolModule, names: string[]): PreviewToolModule {
  return {
    definitions: module.definitions.filter(
      (tool) =>
        typeof tool === 'object' &&
        tool !== null &&
        'name' in tool &&
        typeof tool.name === 'string' &&
        names.includes(tool.name),
    ),
    handlers: (ctx) =>
      Object.fromEntries(
        Object.entries(module.handlers(ctx)).filter(([name]) => names.includes(name)),
      ),
  }
}
