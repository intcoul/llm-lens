import { readFileSync } from 'node:fs'
import { prepare } from './src/review.mjs'
import { render } from './src/render.mjs'

export function renderLens(root, request) {
  return render(prepare(root, request))
}

if (import.meta.main) {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'))
    process.stdout.write(renderLens(process.argv[2] ?? process.cwd(), input) + '\n')
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
