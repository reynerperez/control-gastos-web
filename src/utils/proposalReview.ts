import type { StatementChange } from './statementReview'
import type { Category, Operation } from '@/types'

export type ProposalValues = { description: string | null; category_id: string | null }
export type ProposalChange = {
  operation_id: string
  payment_id: string
  detail_id: string
  expected_version: number
  amount_cents: number
  date: string
  evidence: string
  before: ProposalValues
  after: ProposalValues
}
export type Proposal = { id: string; expires_at: string; changes: ProposalChange[]; result?: ProposalResult | null }
export type ReviewCategory = Pick<Category, 'id' | 'name' | 'icon' | 'color' | 'archived'>
export type ReviewOperation = Pick<Operation, 'id' | 'version' | 'merchant' | 'date' | 'amount' | 'type' | 'breakdown_status'> & {
  transactions: { id: string; purchase_type: string }[]
  details: (ProposalValues & { id: string })[]
}
export type ReviewData = { statements?: StatementChange[]; proposal: Proposal; operations: ReviewOperation[]; categories: ReviewCategory[] }
export type ReviewEdits = Record<string, { values?: ProposalValues; included?: boolean }>

function sameValues(a: ProposalValues, b: ProposalValues) {
  return a.category_id === b.category_id && a.description === b.description
}

// Comparar también el concepto, pues al eliminar una categoría puede cambiar sin editar la cabecera.
function matches(change: ProposalChange, op?: ReviewOperation) {
  return op && op.version === change.expected_version && op.date === change.date &&
    op.type === 'expense' && op.breakdown_status === 'not_required' &&
    Math.round(op.amount * 100) === change.amount_cents &&
    op.transactions.length === 1 && op.transactions[0].id === change.payment_id &&
    op.transactions[0].purchase_type === 'one_time' &&
    op.details.length === 1 && op.details[0].id === change.detail_id && sameValues(op.details[0], change.before)
}

export function reviewProposal({ proposal, operations, categories }: ReviewData, edits: ReviewEdits) {
  const rows = proposal.changes.map(change => {
    const op = operations.find(item => item.id === change.operation_id)
    const edit = edits[change.operation_id]
    const values = edit?.values ?? change.after
    const after = {
      ...values,
      description: values.description === change.before.description ? values.description : values.description?.trim() ?? null,
    }
    const stale = !matches(change, op)
    let issue = ''
    if (stale) issue = 'Este gasto cambió o ya no está disponible. Solicita una propuesta nueva.'
    else if (after.category_id !== change.before.category_id &&
      !categories.some(category => category.id === after.category_id && !category.archived))
      issue = 'Elige una categoría de gasto activa.'
    else if (after.description !== change.before.description &&
      (!after.description || after.description.length > 160 || /\p{C}/u.test(after.description)))
      issue = 'Escribe un concepto de 1 a 160 caracteres.'
    else if (sameValues(change.before, after)) issue = 'Sin cambios respecto al gasto actual.'
    return {
      change, merchant: op?.merchant, values, after, issue, stale,
      included: !issue && (edit?.included ?? true),
      adjusted: !sameValues(change.after, after),
    }
  })
  const selected = rows.filter(row => row.included)
  const impact = new Map<string | null, number>()
  function add(id: string | null, amount: number) {
    impact.set(id, (impact.get(id) ?? 0) + amount)
  }
  for (const { change, after } of selected) {
    if (after.category_id === change.before.category_id) continue
    add(change.before.category_id, -change.amount_cents)
    add(after.category_id, change.amount_cents)
  }
  return { rows, selected, impact: [...impact].filter(([, amount]) => amount !== 0) }
}
export type ReviewRow = ReturnType<typeof reviewProposal>['rows'][number]

// La confirmación local solo vale para la selección y los valores que se mostraron.
export function reviewSelection(data: ReviewData, edits: ReviewEdits) {
  const { selected } = reviewProposal(data, edits)
  const name = (id: string | null) => data.categories.find(c => c.id === id)?.name
  return JSON.stringify([data.proposal.id, data.proposal.expires_at, selected.map(({ change, merchant, after }) =>
    [change, merchant, after, name(change.before.category_id), name(after.category_id)])])
}

export function selectedChanges(rows: ReviewRow[], categories: ReviewCategory[]) {
  const name = (id: string | null) => categories.find(c => c.id === id)?.name ?? null
  return rows.filter(row => row.included).map(({ change, merchant, after }) => ({
    operation_id: change.operation_id,
    expected_version: change.expected_version,
    merchant: merchant ?? null,
    description: after.description,
    category_id: after.category_id,
    previous_category_name: name(change.before.category_id),
    category_name: name(after.category_id),
  }))
}

export type ProposalDecision = { action: 'reconcile'; selection: StatementChange[]; closing_dates: string[]; expense_ids: string[] } | { action: 'discard' } | { action: 'apply'; selection: ReturnType<typeof selectedChanges> }
export type ProposalResult = {
  status: 'aplicada' | 'descartada'
  applied: ReturnType<typeof selectedChanges>
  closing_dates?: string[]
  expense_ids?: string[]
  omitted: number
}
