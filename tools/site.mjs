// Build only the public files for Workers Static Assets. Never upload the workspace.
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, parse } from 'node:path'
import { buildPage } from './build.mjs'
import { packageMeadow } from './meadow.mjs'

const root = join(import.meta.dirname, '..')
const destination = join(root, 'dist')
const stage = mkdtempSync(join(root, '.dist-'))

function emit(file, content) {
  const {name, ext} = parse(file)
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 16)
  const path = 'assets/' + name + '.' + hash + ext
  writeFileSync(join(stage, path), content)
  return '/' + path
}

try {
  mkdirSync(join(stage, 'assets'))
  // Keep the theme bootstrap in the head and the app after the document.
  // Every executable script is same-origin, including the fallback counts.
  const html = buildPage(emit)
    .replace('</head>', '<link rel="canonical" href="https://marginss.com/">\n</head>')
    // later.js requests this file once the visible page has loaded.
    .replace(/<script type="text\/plain" id="grass">([\s\S]*?)<\/script>/, (_, js) =>
      '<script type="text/plain" id="grass" data-src="' + emit('grass.js', js) + '"></script>')
    // Fetch the text font alongside the stylesheet that names it.
    .replace(/<style>[\s\S]*?url\('(\/assets\/geist\.[^']+)'\)/, (match, font) =>
      '<link rel="preload" as="font" type="font/woff2" href="' + font + '" crossorigin>\n' + match)
    .replace(/<style>([\s\S]*?)<\/style>/, (_, css) =>
      '<link rel="stylesheet" href="' + emit('site.css', css) + '">')
    .replace(/<script>([\s\S]*?)<\/script>/g, (_, js) =>
      '<script src="' + emit('site.js', js) + '"></script>')
  writeFileSync(join(stage, 'index.html'), html)
  packageMeadow(stage)
  rmSync(destination, {recursive:true, force:true})
  renameSync(stage, destination)
  console.log('Built dist/ with portfolio and Meadow')
} finally {
  rmSync(stage, {recursive:true, force:true})
}
