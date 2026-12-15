import ts from 'typescript'

import { nativeTokens } from './visible-brand-native.mjs'
import { historicalCli, historicalWord } from './visible-brand-policy.mjs'
import {
  backendBrand,
  desktopBrandModule,
  electronI18n,
  rendererI18n,
} from './visible-brand-ts-values.mjs'

const errorsFile = 'apps/backend/src/lib/errors.ts'
const app = 'apps/backend/src/index-app.ts'
const signIn = 'apps/desktop/src/views/settings/signInSessionsPresentation.ts'
const gradle = 'apps/android/app/build.gradle.kts'
const slackClient = 'apps/backend/src/lib/slack/api/client.ts'
const slackMessaging = 'apps/backend/src/lib/slack/api/messaging.ts'
const compact = (value) => value.replace(/\s+/g, '')

const contracts = {
  brand: [[backendBrand, 'BRAND_NAME', ["BRAND_NAME = 'Mexerica'"]]],
  backend: [
    [backendBrand, 'brandText', ['return text.replace(PRODUCT_WORD, BRAND_NAME)']],
    [backendBrand, 'PRODUCT_WORD', [historicalWord.toString()]],
  ],
  desktop: [
    [
      desktopBrandModule,
      null,
      ["import { BRAND_NAME, pluginsBrandText } from '../../../backend/src/mexerica/brand.ts'"],
    ],
    [
      desktopBrandModule,
      'brandText',
      [
        'text.replace(PRODUCT_WORD, BRAND_NAME)',
        "return labelled.replace(CLI_COMMAND, 'mexerica')",
      ],
    ],
    [desktopBrandModule, 'PRODUCT_WORD', [historicalWord.toString()]],
    [desktopBrandModule, 'CLI_COMMAND', [historicalCli.toString()]],
  ],
  renderer: [
    [rendererI18n, null, ["import { brandText } from '../mexerica/brand.ts'"]],
    [
      rendererI18n,
      't',
      [
        'const english = brandText(englishText(text))',
        'fillText(s, vars, map)',
        "if (locale === 'en')",
        'return fill(english)',
        'const out = fill(brandText(activeMessages[text] ?? english))',
        'return out',
      ],
    ],
  ],
  electron: [
    [electronI18n, null, ["import { brandText } from '../../src/mexerica/brand.ts'"]],
    [electronI18n, 't', ['return fillText(brandText(messages[text] ?? englishText(text)), vars)']],
  ],
  signIn: [
    [
      signIn,
      'sessionDevice',
      ["return t('Web sign-in (nuphos.ai)').replace('nuphos.ai', new URL(WEB_BASE_URL).host)"],
    ],
  ],
  errors: [
    [errorsFile, null, ["import { brandText, pluginsBrandText } from '@/mexerica/brand'"]],
    [
      errorsFile,
      'errorHandler',
      [
        'if (err instanceof AppError)',
        'message: brandText(pluginsBrandText(withoutEnvNames(err.status, err.code, localizedErrorMessage(err.code, err.message, requestLanguage(c)), requestLanguage(c),),),),',
        'message: brandText(pluginsBrandText(err.message))',
        'message: brandText(pluginsBrandText(err instanceof Error ? err.message : String(err)))',
      ],
    ],
    [app, null, ['app.onError(errorHandler)']],
  ],
  payload: [
    [
      backendBrand,
      'brandPayload',
      [
        "if (typeof value === 'string')",
        'return brandText(withoutObjectLinks(value))',
        'value.map(brandPayload)',
        'Object.entries(value).map(([key, field]) => [key, brandPayload(field)])',
      ],
    ],
    [
      slackClient,
      null,
      [
        "import { brandPayload } from '@/mexerica/brand'",
        'JSON.stringify(SHOWN_TO_PEOPLE.test(method) ? brandPayload(body) : body)',
      ],
    ],
    [
      slackMessaging,
      null,
      ["import { brandPayload } from '@/mexerica/brand'", 'JSON.stringify(brandPayload(body))'],
    ],
  ],
  sender: [
    [
      'apps/backend/src/lib/agent/message-system-sender.ts',
      'systemSender',
      ["displayName: displayName === 'Nuphos' ? BRAND_NAME : displayName"],
    ],
    [
      'apps/backend/src/lib/agent/message-metadata.ts',
      null,
      ["export { systemSender } from './message-system-sender'"],
    ],
  ],
  android: [
    [
      gradle,
      null,
      [
        'abstract class MexericaBrandStrings : DefaultTask()',
        String.raw`val element = Regex("""(?s)<(string|plurals|string-array)\b[^>]*?(?<!/)>.*?</\1>""")`,
        `val word = Regex("""${historicalWord.source}""")`,
        'dir.name.startsWith("values")',
        'file.name.startsWith("strings") && file.name.endsWith(".xml")',
        'element.findAll(text).map { it.value }.mapNotNull',
        'value.substring(open).replace(word, "Mexerica").replace("nuphos.ai", "mexerica.app")',
        'writeText(',
        'getByName("debug").res.srcDir("../mexerica/res")',
        'getByName("release").res.srcDir("../mexerica/res")',
        'androidComponents { onVariants { variant -> val task = tasks.register<MexericaBrandStrings>',
        'source.set(layout.projectDirectory.dir("src/main/res"))',
        'variant.sources.res?.addGeneratedSourceDirectory(task, MexericaBrandStrings::output)',
      ],
    ],
  ],
}

export const contractPaths = [
  ...new Set(Object.values(contracts).flatMap((checks) => checks.map(([path]) => path))),
]

function tsContract(path, source, name) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)
  const printer = ts.createPrinter({ removeComments: true })

  if (!name) return printer.printFile(file)
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) {
      return printer.printNode(ts.EmitHint.Unspecified, statement, file)
    }
    if (
      ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.some((item) => item.name.getText() === name)
    ) {
      return printer.printNode(ts.EmitHint.Unspecified, statement, file)
    }
  }

  return ''
}

function contractSource(path, source, name) {
  if (!source) return ''
  if (path === gradle) {
    return [...nativeTokens(source, false)]
      .map(({ start, end }) => source.slice(start, end))
      .join(' ')
  }

  return tsContract(path, source, name)
}

function matches(source, expected) {
  // The TS printer drops optional trailing commas in nested call arguments.
  return compact(source).replaceAll(',)', ')').includes(compact(expected).replaceAll(',)', ')'))
}

export function verifyBrandContracts(sources) {
  const findings = []
  const active = {}

  for (const [name, checks] of Object.entries(contracts)) {
    const broken = checks.find(([path, symbol, clauses]) => {
      const source = contractSource(path, sources.get(path), symbol)

      return clauses.some((clause) => !matches(source, clause))
    })

    active[name] = !broken
    if (broken) {
      findings.push({
        rule: 'VB005',
        path: broken[0],
        context: name,
        value: 'Branding transformation changed',
        line: 1,
        column: 1,
      })
    }
  }
  active.backend &&= active.brand
  active.desktop &&= active.brand
  active.renderer &&= active.desktop
  active.electron &&= active.desktop
  active.signIn &&= active.renderer
  active.sender &&= active.brand
  active.errors &&= active.backend
  active.payload &&= active.backend

  return { active, findings }
}
