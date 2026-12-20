import ts from 'typescript'

const K = ts.SyntaxKind

function style(t) {
  const p = t.parent,
    k = t.kind
  if (ts.isIdentifier(t) || ts.isPrivateIdentifier(t)) {
    if (p.tagName === t) return /^[A-Z]/.test(t.text) ? 'component' : 'tag'
    if (ts.isJsxAttribute(p)) return 'attr'
    const expr = ts.isPropertyAccessExpression(p) && p.name === t ? p : t
    if (
      (ts.isCallExpression(expr.parent) && expr.parent.expression === expr) ||
      (p.name === t && ts.isFunctionLike(p))
    )
      return 'fn'
    return expr !== t ? 'prop' : ''
  }
  if (
    (k >= K.FirstKeyword && k <= K.LastKeyword) ||
    [K.SemicolonToken, K.CommaToken, K.EqualsGreaterThanToken].includes(k)
  )
    return 'kw'
  if (ts.isStringLiteralLike(t) || (k >= K.FirstTemplateToken && k <= K.LastTemplateToken))
    return ts.isJsxAttribute(p) ? 'value' : 'str'
  if (ts.isNumericLiteral(t) || k === K.BigIntLiteral) return 'lit'
  return ''
}

// Tokenize the complete revision first. Token offsets use UTF-16 columns.
export function paint(path, text) {
  const rows = text
    ? text
        .replace(/\n$/, '')
        .split('\n')
        .map((text, i) => ({ n: i + 1, text }))
    : []
  if (!/\.(?:[cm]?[jt]sx?|json)$/i.test(path)) return rows
  const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
  // Unfinished proposals can contain synthetic nodes with invalid token offsets.
  if (tree.parseDiagnostics.length) return rows
  const starts = tree.getLineStarts()
  let pos = 0
  function mark(end, color) {
    if (pos >= end) return
    if (color) {
      let i = tree.getLineAndCharacterOfPosition(pos).line
      while (i < rows.length && starts[i] < end) {
        const a = Math.max(0, pos - starts[i]),
          b = Math.min(rows[i].text.length, end - starts[i])
        if (b > a) (rows[i].tokens ??= []).push([a, b, color])
        i++
      }
    }
    pos = end
  }
  function visit(t) {
    if (t.kind === K.JSDoc) return
    if (t.kind > K.LastToken) {
      for (const child of t.getChildren(tree)) visit(child)
      return
    }
    const start = t.getStart(tree)
    mark(start, /\S/.test(text.slice(pos, start)) ? 'comment' : '')
    mark(t.end, style(t))
  }
  visit(tree)
  mark(text.length, 'comment')
  return rows
}
