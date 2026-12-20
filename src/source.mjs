import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const limit = 1024 * 1024

// Paths appear verbatim in the WebStorm clipboard shortcut.
export function readSource(root, path) {
  if (
    typeof path !== 'string' ||
    /[\\:\x00-\x1f]/.test(path) ||
    path.split('/').some((part) => !part || ['.', '..', '.git'].includes(part.toLowerCase()))
  ) {
    throw Error('Укажи путь относительно корня проекта.')
  }
  const file = join(root, path)
  if (!existsSync(file)) return undefined
  const stat = lstatSync(file)
  const target = relative(realpathSync(root), realpathSync(file))
  if (!stat.isFile() || target === '..' || target.startsWith('..' + sep) || stat.size > limit)
    throw Error('Нужен файл до 1 МБ внутри проекта.')
  return readFileSync(file, 'utf8')
}

export function readBase(root, path, base = 'HEAD') {
  if (typeof base !== 'string' || !/^(?:HEAD(?:~\d+)?|[a-f0-9]{7,40})$/i.test(base))
    throw Error('Укажи HEAD, HEAD~N или SHA.')
  const git = (...args) =>
    execFileSync('git', ['--literal-pathspecs', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: limit,
    })
  try {
    const tree = git('rev-parse', '--verify', base + '^{tree}').trim()
    if (!git('ls-tree', tree, '--', path)) return undefined
    return git('cat-file', 'blob', tree + ':' + path)
  } catch {
    throw Error('Не удалось прочитать файл из Git. Проверь корень репозитория, ревизию и размер файла.')
  }
}
