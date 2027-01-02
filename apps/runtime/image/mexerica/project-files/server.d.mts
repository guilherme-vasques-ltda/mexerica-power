type Args = { repo?: string; path?: string; content?: string; [key: string]: unknown }

export function mexericaProjectFiles(
  folder: string,
  redact: (text: string) => string,
  layers?: { staging?: string | null; saved?: string | null },
): Record<string, ((args: Args) => string) | undefined>
