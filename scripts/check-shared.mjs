import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = fileURLToPath(new URL('../src/', import.meta.url))
const mobile = resolve(process.argv[2] ?? fileURLToPath(new URL('../../cotrol-gastos/', import.meta.url)))
const engine = [
  'bankingDates', 'creditCardRecommendation', 'installments', 'recurringCharges',
  'paymentPeriods', 'upcomingCardPayments', 'cardStatementAmounts', 'movementLedger',
  'paymentSchedule', 'transactionDraft', 'transactionAuthor', 'operationAmounts',
  'dashboardInsights', 'transactionBreakdown', 'loadHistory', 'duplicateDetection',
]
const files = [
  'components/DuplicateReview.tsx', 'tamagui.config.ts', 'types/index.ts', 'constants/theme.ts', 'contexts/FiltersContext.tsx', 'contexts/PeriodContext.tsx',
  'utils/format.ts', 'utils/paymentMethod.ts', 'utils/user.ts',
]
for (const name of engine) {
  files.push(`utils/${name}.ts`)
  const test = `utils/${name}.test.ts`
  if ([web, mobile].some(root => existsSync(resolve(root, test)))) files.push(test)
}

for (const file of files) {
  const paths = [web, mobile].map(root => resolve(root, file))
  const missing = paths.find(path => !existsSync(path))
  if (missing) console.error('Falta el archivo', missing)
  else if (!readFileSync(paths[0]).equals(readFileSync(paths[1]))) console.error('Contenido diferente en', file)
  else continue
  process.exitCode = 1
}
if (!process.exitCode) console.log(`Coinciden los ${files.length} archivos compartidos verificados.`)
