import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { JSDOM } from 'jsdom'
import { renderLens } from '../lens.mjs'
import { prepare } from '../src/review.mjs'
import { fileIcon, iconPath } from '../icons/index.mjs'
import icons from '../icons/files.json' with { type: 'json' }

const path = 'cart.ts'

function fixture(t, source) {
  const root = mkdtempSync(join(tmpdir(), 'lens-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, path), source)
  return root
}

function openCard(t, root, request, clipboard) {
  // jsdom 20 has no container-query parser or layout engine. Keep the rules parseable.
  const html = renderLens(root, { path, ...request }).replace('@container (', '@media (')
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    beforeParse(window) {
      window.navigator.clipboard = clipboard
    },
  })
  t.after(() => dom.window.close())
  return dom.window.document
}

test('proposal renders old and new lines in order without writing the source', async (t) => {
  const source = 'const left = 1;\nconst right = 2;\n'
  const root = fixture(t, source)
  const copied = []
  const doc = openCard(
    t,
    root,
    {
      mode: 'changes',
      summary: 'Проверяем правую границу.',
      edits: [{ from: 'right = 2', to: 'right = 3' }],
      notes: [
        { side: 'old', line: 2, text: 'Граница включительная.' },
        { line: 2, text: 'Граница включительная.' },
      ],
    },
    { writeText: async (value) => copied.push(value) }
  )
  assert.equal(readFileSync(join(root, path), 'utf8'), source)
  assert.deepEqual(
    [...doc.querySelectorAll('.line')].map((row) => row.className),
    ['line', 'line removed', 'line added']
  )
  const change = doc.querySelector('details.edit')
  assert.equal(change.open, false)
  const number = doc.querySelector('.added .ln')
  number.click()
  await setImmediate()
  assert(number.querySelector('.copy-check'))
  assert(!change.open)
  doc.querySelector('.filename').click()
  await setImmediate()
  assert.deepEqual(copied, ['cart.ts:2', 'cart.ts'])
  assert(!number.querySelector('.copy-check'))
  const note = doc.querySelector('.general')
  assert(note.hidden)
  doc.querySelector('.file-note').click()
  assert(!note.hidden)
  for (const kind of ['removed', 'added']) {
    doc.querySelector('.' + kind).click()
    assert.equal(change.open, kind === 'removed')
    assert(!note.hidden)
  }
})

test('the tab makes room for the error button without suppressing the error', (t) => {
  const root = fixture(t, 'const total = 1')
  for (const type of ['error', 'unhandledrejection']) {
    const doc = openCard(t, root, {
      mode: 'explain',
      summary: 'Проверяем вкладку.',
      notes: [{ line: 1, text: 'Сумма.' }],
    })
    const window = doc.defaultView
    const heading = doc.querySelector('.heading')
    assert.equal(window.getComputedStyle(heading).maxWidth, 'calc(100% - 42px)')
    const event = new window.Event(type, { cancelable: true })
    window.dispatchEvent(event)
    assert.equal(event.defaultPrevented, false)
    assert.equal(window.getComputedStyle(heading).maxWidth, 'calc(100% - 86px)')
  }
})

test('a long filename has no tooltip and copies the full relative path', async (t) => {
  const name = 'long-file-name-'.repeat(8) + 'test.ts'
  const file = 'src/cart/' + name
  const copied = []
  const doc = openCard(
    t,
    fixture(t, ''),
    {
      path: file,
      mode: 'changes',
      after: 'const total = 1',
      summary: 'Проверяем вкладку.',
      notes: [{ line: 1, text: 'Сумма.' }],
    },
    { writeText: async (value) => copied.push(value) }
  )
  const button = doc.querySelector('.filename')
  const label = button.querySelector('.label')
  const style = doc.defaultView.getComputedStyle(label)
  assert.equal(style.whiteSpace, 'nowrap')
  assert.equal(style.overflow, 'hidden')
  assert.equal(style.textOverflow, 'ellipsis')
  assert.equal(label.textContent, name)
  assert.equal(doc.querySelector('.heading [data-tooltip], .heading [title]'), null)
  label.click()
  await setImmediate()
  assert.deepEqual(copied, [file])
  assert.equal(doc.querySelector('.announcement').textContent, 'Скопировано ' + file)
})

test('manual copy selects the path and Escape returns focus to the filename', (t) => {
  const doc = openCard(t, fixture(t, 'const total = 1'), {
    mode: 'explain',
    summary: 'Проверяем ручное копирование.',
    notes: [{ line: 1, text: 'Сумма.' }],
  })
  const button = doc.querySelector('.filename')
  button.click()
  const input = doc.querySelector('.copy-path input')
  assert.equal(doc.activeElement, input)
  assert.equal(input.value.slice(input.selectionStart, input.selectionEnd), path)
  input.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: 'Escape' }))
  assert.equal(doc.activeElement, button)
  assert.equal(doc.querySelector('.copy-path'), null)
})

test('explain keeps every line once, folds gaps and distinguishes adjacent notes', (t) => {
  const source = Array.from({ length: 101 }, (_, i) => 'const item' + i + ' = ' + i + ';').join('\r\n')
  const root = fixture(t, source)
  const doc = openCard(t, root, {
    mode: 'explain',
    summary: 'Разбираем три участка.',
    context: 1,
    notes: [
      { line: 5, end: 6, text: 'Первое место.' },
      { line: 7, text: 'Второе.' },
      { line: 80, text: 'Третье.' },
    ],
  })
  assert.equal(doc.querySelectorAll('.file-note').length, 1)
  assert.equal(doc.querySelectorAll('.added,.removed').length, 0)
  assert.equal(doc.querySelectorAll('.focus').length, 4)
  assert.equal(doc.querySelectorAll('.edit').length, 3)
  assert.equal(doc.querySelectorAll('.gap').length, 3)
  assert.equal(doc.querySelector('.lines').style.getPropertyValue('--digits'), '3')
  assert.deepEqual(
    [...doc.querySelectorAll('.digits')].map((el) => Number(el.textContent)),
    Array.from({ length: 101 }, (_, i) => i + 1)
  )
  const gap = doc.querySelector('.gap')
  gap.querySelector('summary').click()
  assert(gap.open)
  gap.querySelector('summary').click()
  assert(!gap.open)
})

test('the file note, block note and expanded context survive a state restore', (t) => {
  const doc = openCard(t, fixture(t, 'a\nb'), {
    mode: 'explain',
    context: 0,
    summary: 'Две строки.',
    notes: [{ line: 2, text: 'Вторая строка.' }],
  })
  const window = doc.defaultView
  let saved
  window.openai = { setWidgetState: async (state) => { saved = state } }
  const restore = (widgetState) => window.dispatchEvent(new window.CustomEvent('openai:set_globals', {
    detail: { globals: { widgetState } },
  }))
  const button = doc.querySelector('.file-note')
  const note = doc.getElementById(button.getAttribute('aria-controls'))
  doc.querySelector('.gap summary').click()
  doc.querySelector('.edit summary').click()
  button.click()
  restore(null)
  assert(note.hidden)
  assert.equal(doc.querySelectorAll('details[open]').length, 0)
  restore(saved)
  assert(!note.hidden)
  assert.equal(button.getAttribute('aria-expanded'), 'true')
  assert.equal(doc.querySelectorAll('details[open]').length, 2)
})

test('Git compares a working file with a Git tree, including deleted and new files', (t) => {
  const root = fixture(t, 'a\nb\nc\n')
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  git('init', '-q')
  git('add', path)
  const base = git('write-tree')
  const request = { path, mode: 'changes', base, context: 0, summary: 'Упрощаем файл.' }
  writeFileSync(join(root, path), 'a\nc\n')
  const doc = openCard(t, root, { ...request, notes: [{ side: 'old', line: 2, text: 'Лишний шаг.' }] })
  assert.equal(doc.querySelector('.removed').textContent, '2b')
  assert.equal(doc.querySelector('.edit .hint').textContent, 'Лишний шаг.')
  rmSync(join(root, path))
  const deleted = openCard(t, root, {
    ...request,
    notes: [{ side: 'old', line: 1, end: 3, text: 'Удаляем файл целиком.' }],
  })
  assert.equal(deleted.querySelectorAll('.edit .removed').length, 3)
  writeFileSync(join(root, 'new.ts'), 'x')
  const added = openCard(t, root, {
    ...request,
    path: 'new.ts',
    notes: [{ line: 1, text: 'Оставляем один шаг.' }],
  })
  assert.equal(added.querySelector('.edit .added').textContent, '1x')
})

test('all modes require a file summary and nonempty notes', (t) => {
  const root = fixture(t, 'a')
  for (const mode of ['explain', 'changes']) {
    const request = { path, mode, ...(mode === 'changes' && { after: 'a\nb' }) }
    for (const summary of [undefined, '', '  '])
      assert.throws(() => renderLens(root, { ...request, summary }), /summary/)
    for (const notes of [undefined, []])
      assert.throws(() => renderLens(root, { ...request, summary: 'Шаги.', notes }), /notes/)
  }
})

test('a change cannot borrow a missing note from its neighbour or the other side', (t) => {
  const root = fixture(t, 'a\nb\nc')
  const request = { path, mode: 'changes', after: 'a\nx\n\ny\nc\nz', summary: 'Меняем шаги.' }
  const notes = [{ line: 2, text: 'Заменяем шаг.' }, { line: 4, text: 'Добавляем шаг.' }]
  assert.throws(() => prepare(root, { ...request, notes }), /old:2, new:3, new:6/)
  notes.push(
    { line: 2, side: 'old', text: 'Заменяем шаг.' },
    { line: 3, text: 'Отделяем шаги.' },
    { line: 6, text: 'Завершаем.' }
  )
  const doc = openCard(t, root, { ...request, notes })
  const rows = doc.querySelectorAll('.added,.removed')
  assert.equal(rows.length, 5)
  for (const row of rows) {
    const edit = row.closest('details.edit')
    assert(edit.querySelector('.hint').textContent.trim())
    row.click()
    assert(edit.open)
    row.click()
    assert(!edit.open)
  }
})

test('source and notes are escaped, even inside a proposal for a new file', (t) => {
  const root = fixture(t, 'untouched')
  const unsafe = '</span><script>window.injected=true</script>{{name}}'
  const doc = openCard(t, root, {
    mode: 'changes',
    path: 'new.txt',
    after: unsafe,
    summary: unsafe,
    notes: [{ line: 1, text: unsafe }],
  })
  assert.equal(doc.querySelector('.line').textContent, '1' + unsafe)
  assert.equal(doc.querySelector('.general').textContent, unsafe)
  assert.equal(doc.querySelector('.edit .hint').textContent, unsafe)
  assert.equal(doc.defaultView.injected, undefined)
})

test('ambiguous replacements, missing lines, outside paths and mixed modes are rejected', (t) => {
  const root = fixture(t, 'one\none')
  const run = (options) => prepare(root, { path, mode: 'changes', summary: 'Проверка.', ...options })
  assert.throws(() => run({ edits: [{ from: 'one', to: 'two' }] }), /ровно один/)
  assert.throws(() => run({ mode: 'explain', notes: [{ line: 3, text: 'x' }] }), /не найдены/)
  assert.throws(() => run({ path: '../private', after: 'hi' }), /относительно/)
  assert.throws(() => run({ mode: 'explain', after: 'hi' }), /changes/)
  assert.throws(() => run({ after: 'one\none' }), /Нет построчных/)
})

test('file icons cover aliases, config files, badges and unknown formats', () => {
  assert.equal(iconPath('styles.module.CSS'), 'css.svg')
  assert.equal(iconPath('styles.module.scss'), 'sass.svg')
  assert.equal(iconPath('file.scss'), iconPath('file.sass'))
  assert.equal(iconPath('.gitlab-ci.yml.back'), iconPath('file.yml'))
  assert.equal(iconPath('lib/x.spec.tsx'), iconPath('x.test.tsx'))
  assert.notEqual(iconPath('file.ts'), iconPath('file.tsx'))
  assert.equal(iconPath('file.unknown-format'), icons['*'])
  for (const ext of ['coffee', 'j2', 'tpl', 'crt', 'key']) {
    assert.match(fileIcon('file.' + ext), /<text /)
  }
})

test('every configured file type resolves to a bundled SVG', () => {
  const files = readdirSync(new URL('../icons/svg/', import.meta.url)).filter((name) => name.endsWith('.svg'))
  assert.deepEqual(new Set(Object.values(icons)), new Set(files))
  for (const [aliases, asset] of Object.entries(icons)) {
    for (const name of aliases.split(' ')) {
      assert.equal(iconPath(name), asset, name)
      assert.match(fileIcon(name), /<svg class="file-icon"/, name)
    }
  }
})

test('incomplete JSON proposals retain their lines even when parsing fails', (t) => {
  const root = fixture(t, '')
  const after = '"a": true,\n"b": false\n}'
  const doc = openCard(t, root, {
    mode: 'changes', path: 'partial.json', after, summary: 'Настройки.',
    notes: [{ line: 1, end: 3, text: 'Задаём значения флагов.' }],
  })
  assert.equal(doc.querySelectorAll('.added').length, 3)
  assert.equal(doc.querySelector('.added').textContent, '1"a": true,')
})

test('TSX keeps components, tags and attributes distinct', (t) => {
  const root = fixture(t, '')
  const after = 'const box = <div><Spinner className="loader" /></div>'
  const doc = openCard(t, root, {
    mode: 'changes', path: 'box.tsx', after, summary: 'Загрузка.',
    notes: [{ line: 1, text: 'Показываем индикатор загрузки.' }],
  })
  assert.equal(doc.querySelector('.component').textContent, 'Spinner')
  assert.equal(doc.querySelector('.tag').textContent, 'div')
  assert.equal(doc.querySelector('.attr').textContent, 'className')
})
