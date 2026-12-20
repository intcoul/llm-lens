import { diff } from 'node:util'
import { readSource, readBase } from './source.mjs'
import { paint } from './highlight.mjs'

const removedSign = diff(['old'], [])[0][0]
const isLineNumber = (n) => Number.isInteger(n) && n > 0
const checkText = (s) => {
  if (typeof s !== 'string' || Buffer.byteLength(s) > 1024 * 1024 || s.includes('\0'))
    throw Error('Ожидается текст до 1 МБ.')
  return s.replace(/\r\n?/g, '\n')
}

function proposal(file, current) {
  if (file.after !== undefined && file.edits !== undefined) throw Error('Выбери after или edits.')
  if (file.edits === undefined) return checkText(file.after)
  if (!Array.isArray(file.edits) || !file.edits.length || current == null)
    throw Error('Для edits нужен файл и список замен.')
  let text = current
  for (const edit of file.edits) {
    const from = checkText(edit.from),
      to = checkText(edit.to)
    if (!from || !text.includes(from) || text.indexOf(from) !== text.lastIndexOf(from))
      throw Error('Каждая замена должна находиться ровно один раз. Добавь контекст.')
    text = text.replace(from, () => to)
  }
  return checkText(text)
}

function changes(old, next) {
  const result = []
  let a = 0,
    b = 0
  // Bound Myers' worst case for unrelated large revisions.
  if (old.length + next.length > 20000 || Math.abs(old.length - next.length) > 5000)
    throw Error('Слишком большой diff для LLM Lens.')
  const lines = (rows) => rows.map((row) => row.text)
  const parts = !old.length
    ? next.map(() => [-removedSign])
    : !next.length
    ? old.map(() => [removedSign])
    : diff(lines(old), lines(next))
  // Keep the old lines above their replacements regardless of the runtime's edit order.
  const additions = []
  for (const [sign] of parts) {
    if (!sign) {
      result.push(...additions, next[b++])
      additions.length = 0
      a++
    } else if (sign === removedSign) result.push({ ...old[a++], kind: 'removed' })
    else additions.push({ ...next[b++], kind: 'added' })
  }
  result.push(...additions)
  return result
}

function annotate(rows, notes, explain) {
  if (!Array.isArray(notes) || !notes.length) throw Error('Добавь пояснения в notes.')
  for (const { line, end = line, side = 'new', text } of notes) {
    if (
      !isLineNumber(line) ||
      !isLineNumber(end) ||
      end < line ||
      !['old', 'new'].includes(side) ||
      typeof text !== 'string' ||
      !text.trim()
    )
      throw Error('Проверь диапазон строк и текст пояснения.')
    const selected = rows.filter(
      (row) => (row.kind === 'removed') === (side === 'old') && row.n >= line && row.n <= end
    )
    if (selected.length !== end - line + 1)
      throw Error('Строки не найдены. Для удалённых строк укажи side=old.')
    for (const row of selected) {
      if (row.note) throw Error('Диапазоны пояснений пересекаются.')
      if (explain) row.kind = 'focus'
      if (!row.kind) throw Error('В режиме changes привяжи пояснение к изменению.')
      row.note = text
    }
  }
  const missing = rows.filter((row) => row.kind && !row.note)
  if (missing.length) {
    const lines = missing.slice(0, 10).map((row) => (row.kind === 'removed' ? 'old' : 'new') + ':' + row.n)
    throw Error('Добавь пояснения в notes для строк ' + lines.join(', ') + (missing.length > 10 ? '…' : '.'))
  }
}

function group(rows, context) {
  const blocks = []
  let visibleUntil = -1
  let next = 0
  for (const [i, row] of rows.entries()) {
    // Look ahead for the next marked row, keeping both edges of each gap.
    while (next < rows.length && !rows[next].kind) next++
    if (row.kind) {
      visibleUntil = i + context
      next = i + 1
    }
    const visible = i <= visibleUntil || (next < rows.length && next <= i + context)
    const type = row.kind ? 'marked' : visible ? 'plain' : 'gap'
    let block = blocks.at(-1)
    if (block?.type !== type || row.note !== block.note) {
      block = { type, rows: [], note: row.note }
      blocks.push(block)
    }
    block.rows.push(row)
  }
  return blocks
}

export function prepare(root, request) {
  const { mode, path, summary, context = 3, notes, base, after, edits } = request
  if (!['explain', 'changes'].includes(mode)) throw Error('Выбери explain или changes.')
  if (typeof summary !== 'string' || !summary.trim()) throw Error('Добавь заметку к файлу в summary.')
  if (!Number.isSafeInteger(context) || context < 0) throw Error('Проверь context.')
  const proposed = edits !== undefined || after !== undefined
  const explain = mode === 'explain'
  if (explain && (proposed || base !== undefined)) throw Error('Для правок выбери changes.')
  if (proposed && base !== undefined) throw Error('Предложение сравнивается с рабочим файлом.')
  const raw = readSource(root, path)
  const current = raw === undefined ? undefined : checkText(raw)
  const before = explain || proposed ? current : readBase(root, path, base)
  const result = proposed ? proposal(request, current) : current
  if (before == null && result == null) throw Error('Файл не найден.')
  const painted = paint(path, result ?? '')
  const rows = explain ? painted : changes(paint(path, checkText(before ?? '')), painted)
  if (!explain && !rows.some((row) => row.kind)) throw Error('Нет построчных изменений.')
  annotate(rows, notes, explain)
  return { path, summary, blocks: group(rows, context) }
}
