const PAGE_SIZE = 1000

type Page<T> = {
  data: T[] | null
  count: number | null
  error: unknown
}

/** El servidor puede devolver menos filas de las solicitadas incluso en páginas intermedias. */
export async function loadHistory<T extends { id: string }>(
  fetchPage: (from: number, to: number) => PromiseLike<Page<T>>,
): Promise<T[] | null> {
  const rows: T[] = []
  const ids = new Set<string>()
  let total: number | undefined
  do {
    const { data, count, error } = await fetchPage(rows.length, rows.length + PAGE_SIZE - 1)
    if (error || !data || count === null) return null
    total ??= count
    // Si cambió el historial durante la lectura, no publicar un resultado parcial.
    if (count !== total || rows.length + data.length > total) return null
    if (!data.length && rows.length < total) return null
    for (const row of data) {
      if (ids.has(row.id)) return null
      ids.add(row.id)
      rows.push(row)
    }
  } while (rows.length < total)
  return rows
}
