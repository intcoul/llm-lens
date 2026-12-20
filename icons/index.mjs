import { readFileSync } from 'node:fs'
import groups from './files.json' with { type: 'json' }

const mappings = new Map()
const cache = new Map()
for (const [names, resource] of Object.entries(groups)) {
  for (const name of names.split(' ')) mappings.set(name, resource)
}

const badges = new Map([
  ['coffee', ['COF', '#C59B76']],
  ['j2', ['J2', '#D18B73']],
  ['tpl', ['TPL', '#D9B16C']],
  ['crt', ['CRT', '#87B793']],
  ['key', ['KEY', '#D9B16C']],
])

export function iconPath(path) {
  const name = path.split(/[\\/]/).pop().toLowerCase().replace(/^\./, '')
  const base = name.replace(/\.(example|bak|back)$/, '')
  if (/^dockerfile([._-]|$)/.test(base)) return mappings.get('dockerfile')
  const config = base.match(
    /^(env|npmrc|eslintrc|stylelintrc|prettierrc|(?:prettier|eslint|stylelint|vite)\.config)\./
  )
  if (config) return mappings.get(config[1])
  const parts = base.split('.')
  const ext = parts.at(-1)
  if (badges.has(ext)) return 'badge:' + ext
  return (
    mappings.get(base) ??
    mappings.get(parts.slice(-2).join('.')) ??
    mappings.get(ext) ??
    mappings.get(name.split('.').at(-1)) ??
    mappings.get(parts.length === 1 ? 'txt' : '*')
  )
}

function badge([label, color]) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">
  <path fill="#9AA7B0" opacity=".8" d="M7 1v4H3zm1 0h5v7H3V6h5z"/>
  <path fill="${color}" opacity=".85" d="M1 9h15v7H1z"/>
  <text fill="#22282B" x="8.5" y="15" font-size="6.8" font-weight="bold" font-family="Arial,sans-serif" text-anchor="middle">${label}</text>
</svg>`
}

export function fileIcon(path) {
  const asset = iconPath(path)
  if (!cache.has(asset)) {
    const raw = asset.startsWith('badge:')
      ? badge(badges.get(asset.slice(6)))
      : readFileSync(new URL(`./svg/${asset}`, import.meta.url), 'utf8')
    if (!raw.includes('<svg ') || /<script|<foreignObject|\son\w+=|(?:href|src)="(?!#)/i.test(raw)) {
      throw Error('Unexpected SVG: ' + asset)
    }
    const svg = raw
      .replace(/<\?xml[^>]+>/, '')
      .trim()
      .replace(
        /<svg\b([^>]*)>/,
        (_, attrs) =>
          '<svg class="file-icon" aria-hidden="true" width="14" height="14"' +
          attrs.replace(/\s(?:width|height)="[^"]*"/g, '') +
          '>'
      )
    cache.set(asset, svg)
  }
  return cache.get(asset)
}
