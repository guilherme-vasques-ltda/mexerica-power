// Mexerica (MEP-2716): which names of a project are files anyone here may touch. On its own so the
// Desktop can use it without bundling the server.
/** Never read nor listed, in any letter case: git's own, the engines' settings and key files. */
const CLOSED =
  /^(?:\.git|\.claude|\.codex|\.mcp\.json|\.envrc|\.netrc|\.npmrc|\.env(?!\.(?:example|sample|template)$)(?:\..*)?)$/i

/** Never written either: git's own files and hooks, and key files. No confirmation lifts these. */
const NEVER_WRITTEN =
  /^(?:\.git|\.gitattributes|\.gitmodules|\.husky|\.githooks|\.netrc|\.npmrc|\.env(?!\.(?:example|sample|template)$)(?:\..*)?)$/i

/**
 * Characters a person does not see, or that make a line read as something else: controls, a lone
 * carriage return, line and paragraph separators, direction marks, zero width, blank letters, tags
 * and variation selectors. U+FE0F right after an emoji is how emoji are written.
 */
export const UNSEEN =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u115F\u1160\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2069\u3164\uFE00-\uFE0E\uFEFF\uFFA0\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]|(?<!\p{Extended_Pictographic})\uFE0F|\r(?!\n)/u

/**
 * What configures an agent, an editor or CI, and what a common command runs or installs from: any
 * dot file or folder but the few that only list or format, and these names.
 */
const SENSITIVE =
  /(?:^|\/)\.(?!(?:gitignore|gitkeep|dockerignore|editorconfig)$)|(?:^|\/)(?:agents(?:\.override)?\.md|claude(?:\.local)?\.md|gemini\.md|opencode\.jsonc?|package(?:-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|bunfig\.toml|[\w-]+\.lock|go\.sum|go\.mod|(?:gnu)?makefile|cmakelists\.txt|justfile|taskfile\.ya?ml|jenkinsfile|lefthook(?:-local)?\.ya?ml|dockerfile(?:\.[\w-]+)?|(?:docker-)?compose(?:\.[\w-]+)?\.ya?ml|requirements[\w.-]*\.txt|setup\.py|setup\.cfg|conftest\.py|pyproject\.toml|cargo\.toml|build\.rs|gemfile|rakefile|composer\.json|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?|pom\.xml|tsconfig(?:\.[\w-]+)?\.json)$|\.(?:sh|bash|zsh|fish|ps1|psm1|bat|cmd)$|\.config\.(?:[cm]?[jt]s|json)$|(?:^|\/)scripts\//i

export const sensitivePath = (key) => SENSITIVE.test(key)

const plainName = (part) =>
  part !== '' && part !== '.' && part !== '..' && !/[:\/\\\u0000-\u001F]|[. ]$|~\d/.test(part)

/**
 * A part of a path that no system reads as another name: no stream, short name, tail dot or space,
 * nothing unseen, and no look-alike letters that fold into a name treated with care.
 */
function oneName(part) {
  if (!plainName(part) || UNSEEN.test(part)) return false
  const folded = part.normalize('NFKC')

  return (
    folded === part ||
    (plainName(folded) &&
      !CLOSED.test(folded) &&
      !NEVER_WRITTEN.test(folded) &&
      !sensitivePath(folded) &&
      !sensitivePath(`${folded}/`))
  )
}

export const plainPart = (part) => oneName(part) && !CLOSED.test(part)

/** The AI's and the editor's settings may be prepared, unseen; they start unticked (changes.mjs). */
export const writablePart = (part) => oneName(part) && !NEVER_WRITTEN.test(part)
