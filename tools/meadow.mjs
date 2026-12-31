import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const original = fileURLToPath(new URL('../../homepage/', import.meta.url))
// Only the assets used by the original page, without earlier preview videos.
const files = new Set([
  'index.html', 'home.css', 'projects.js', 'home.js', 'gallery.js', 'brush.js',
  'land.js', 'field.js', 'sky.js', 'sky-flow.js', 'sky-ink.js', 'meadow.js',
  'favicon.png', 'favicon.ico', 'apple-touch-icon.png', 'geist.woff2',
  'clouds.webp', 'blades-v2.bin', 'grass-v5-2560.avif', 'grass-v3-1280.webp',
  'previews/night-ride-songs.webp', 'previews/night-ride-songs-960.mp4',
  'previews/night-ride-songs-1600.mp4',
])

function documentHTML(html) {
  const notices = ['Bootstrap-Icons-LICENSE.txt', 'Geist-OFL.txt']
    .map(name => readFileSync(join(original, 'licenses', name), 'utf8')).join('\n')
  return html
    .replace('<title>marginss</title>', '<title>Meadow · marginss</title>\n  <link rel="canonical" href="https://marginss.com/meadow">')
    // Load the stylesheet without an inline event handler under script-src 'self'.
    .replace(/<link rel="stylesheet" href="home\.css" media="print"[^>]+>\s*<noscript>(.*?)<\/noscript>/, '$1')
    .replace('</body>', () => '<script type="text/plain" id="licenses">' + notices.replaceAll('<', '&lt;') + '</script>\n</body>')
}

export function packageMeadow(destination) {
  const output = join(destination, 'meadow')
  mkdirSync(join(output, 'previews'), { recursive: true })
  for (const name of files) {
    const source = join(original, 'public', name)
    const target = join(output, name)
    if (!/\.(html|css|js)$/.test(name)) {
      copyFileSync(source, target)
      continue
    }
    let text = readFileSync(source, 'utf8')
    if (name === 'index.html') text = documentHTML(text)
    // /meadow has no trailing slash. Root the known asset URLs explicitly so
    // fragment-only SVG references remain local to the document.
    text = text.replace(/(["'])([\w./-]+)(?=["'?])/g, (match, quote, path) =>
      files.has(path) ? quote + '/meadow/' + path : match)
    writeFileSync(target, text)
  }
}
