import { CodeBlock, CodeBlockCopyButton } from 'streamdown'

import { COLORED_CHARS } from './limits'
import { useFenceCode } from './longFences'
import { PlainCodeBlock } from './PlainCodeBlock'
import { WITH_CONTROL, useCodeView } from './useCodeView'

/** A fence whose language may show as more than code, in the chat's own code block. */
export function FencedCode({
  code: written,
  language,
  isIncomplete,
}: {
  code: string
  language: string
  isIncomplete: boolean
}) {
  const code = useFenceCode(written)
  const { control, preview } = useCodeView({ language, code, ready: !isIncomplete })

  return (
    <div className={control ? WITH_CONTROL : undefined}>
      {preview ??
        (code.length > COLORED_CHARS ? (
          <PlainCodeBlock code={code} language={language} control={control} />
        ) : (
          <CodeBlock
            code={code}
            language={language}
            isIncomplete={isIncomplete}
            lineNumbers={false}
          >
            {control}
            <CodeBlockCopyButton />
          </CodeBlock>
        ))}
    </div>
  )
}
