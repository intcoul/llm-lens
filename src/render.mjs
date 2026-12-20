import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { fileIcon } from '../icons/index.mjs'

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8').trim()
const template = [
  '<style>',
  read('lens.css'),
  '</style>',
  read('template.html'),
  '<script>',
  read('client.js'),
  '</script>',
].join('\n')
const escape = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

function line({ text, n, tokens = [], kind }) {
  const indent = text.match(/^[ \t]*/)[0]
  const depth = indent.replaceAll('\t', '  ').length
  let offset = indent.length
  let code = ''
  for (const [from, to, color] of tokens) {
    if (to <= offset) continue
    code += escape(text.slice(offset, from))
    code += '<span class="' + color + '">' + escape(text.slice(Math.max(from, offset), to)) + '</span>'
    offset = to
  }
  code += escape(text.slice(offset))
  const number =
    '<button type="button" class="ln" aria-label="Скопировать путь к строке ' +
    n +
    '"><span class="digits">' +
    n +
    '</span></button>'
  const cls = kind ? 'line ' + kind : 'line'
  return '<span class="' + cls + '" style="--depth:' + depth + 'ch">' + number + code + '</span>'
}

function gap(id, rows, content) {
  const range = rows[0].n + '–' + rows.at(-1).n
  return `<details class="gap" id="${id}">
<summary aria-label="Строки ${range}">
  <svg class="ripple" aria-hidden="true">
    <defs><pattern id="${id}-wave" patternUnits="userSpaceOnUse" width="16" height="9">
      <path d="M0 4.5 Q4 1 8 4.5 T16 4.5" fill="none" stroke="currentColor"/>
    </pattern></defs>
    <rect width="100%" height="9" fill="url(#${id}-wave)"/>
  </svg>
  <svg class="chevron" aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4.25 6 8l4-3.75"/></svg>
</summary>
<div class="slice"><span class="close-gap" aria-hidden="true"><i></i></span>
${content}
</div></details>`
}

function section({ type, rows, note }, id) {
  const content = rows.map(line).join('\n')
  if (type === 'gap') return gap(id, rows, content)
  if (!note) return content
  return `<details class="edit" id="${id}"><summary>${content}</summary><aside class="hint">${escape(
    note
  )}</aside></details>`
}

export function render({ path, summary, blocks }) {
  const id =
    'lens-' +
    createHash('sha256')
      .update(JSON.stringify([path, summary, blocks]))
      .digest('hex')
      .slice(0, 12)
  const maxNumber = blocks.reduce((max, block) => block.rows.reduce((n, row) => Math.max(n, row.n), max), 0)
  const values = {
    path: escape(path),
    name: escape(basename(path)),
    note: escape(summary),
    icon: fileIcon(path),
    digits: String(maxNumber).length,
    rows: blocks.map((block, i) => section(block, id + '-' + i)).join('\n'),
  }
  // Apply structural substitutions before inserting source code or user notes.
  return template
    .replaceAll('lens-copy-location', id)
    .replaceAll('model-note', id + '-note')
    .replace(/{{(path|name|note|icon|digits|rows)}}/g, (_, key) => values[key])
}
