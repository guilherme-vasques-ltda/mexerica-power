// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { demo } from './fixtures.mjs'

const comparison = await demo()
const late = comparison.matches.filter(({ outsideTolerance }) => outsideTolerance)

console.log(
  JSON.stringify(
    {
      mode: 'synthetic-comparison',
      matched: comparison.matches.length,
      late,
      onlyDirect: comparison.onlyDirect,
      onlyComposio: comparison.onlyComposio,
      duplicateDirect: comparison.duplicateDirect.length,
      duplicateComposio: comparison.duplicateComposio.length,
    },
    null,
    2,
  ),
)
