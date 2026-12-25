// New Desktop screens use logical sides (Urdu is right to left) and sizes from the type scale.
import { addedLines, finish } from './changed.mjs'

const SIDES =
  /(?<![\w-])-?(?:(?:ml|mr|pl|pr)-[\w.[\]]+|border-[lr](?:-\w+)?(?![\w-])|rounded-[lr](?:-\w+)?(?![\w-])|text-(?:left|right)(?![\w-])|(?:left|right)-(?!1\/2)[\d[][\w.\]]*)/
const LEGACY_SIZE = /text-\[(?:9|10|10\.5|11\.5|13\.5|14\.5|17)px\]/
const problems = addedLines(/^apps\/desktop\/src\/.*\.tsx$/).flatMap((line) => {
  const side = /(?:rtl|ltr):/.test(line) ? null : SIDES.exec(line)
  const size = LEGACY_SIZE.exec(line)

  return [side && `physical side: ${side[0]}`, size && `size off the scale: ${size[0]}`].filter(
    Boolean,
  )
})

finish([...new Set(problems)])
