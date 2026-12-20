import { Kbd } from '../../components/ui/kbd'

/** A translated sentence with `{keys}` drawn as a key cap, wherever the language puts it. */
export function KeysSentence({ text, combo }: { text: string; combo: string }) {
  const [before, ...after] = text.split('{keys}')

  return (
    <>
      {before}
      {after.length > 0 && <Kbd combo={combo} className="align-middle" />}
      {after.join('{keys}')}
    </>
  )
}
