// The offline file and the website share one template, asset list and data policy.
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { extname, join } from 'node:path'
import { berlin } from './state.mjs'

const root = join(import.meta.dirname, '..')
const source = file => readFileSync(join(root, file), 'utf8')
const styles = ['style.css', 'controls.css', 'calendars.css', 'projects.css']
const scripts = ['calendars.js', 'app.js', 'projects.js', 'later.js']
const grass = ['grass/land.js', 'grass/brush.js', 'grass/field.js', 'grass/meadow.js']
const licenses = ['Bootstrap-Icons-LICENSE', 'Geist-OFL', 'coss-ui', 'devicon', 'lobe-icons', 'lucide', 'phosphor', 'simple-icons']
const types = {'.mp4':'video/mp4', '.avif':'image/avif', '.png':'image/png', '.webp':'image/webp', '.woff2':'font/woff2', '.bin':'application/octet-stream', '.svg':'image/svg+xml'}
const dataURL = (file, bytes) => 'data:' + types[extname(file)] + ';base64,' + bytes.toString('base64')

function validDate(d) {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d
}

function snapshot(name) {
  // Only public day totals belong in a release, even if a local export gains fields.
  // A fresh clone has no counts yet and starts with empty charts.
  const file = 'data/' + name + '.json'
  const today = berlin.format(new Date())
  const {from, through, days, past = {}} = existsSync(join(root, file)) ? JSON.parse(source(file)) :
    {from:today.slice(0, 4) + '-01-01', through:today, days:{}}
  if (!validDate(from) || !validDate(through) || from !== through.slice(0, 4) + '-01-01' ||
      !days || typeof days !== 'object' || Array.isArray(days)) throw Error('Bad ' + name + ' snapshot')
  let sum = 0
  for (const [d, count] of Object.entries(days)) {
    if (!validDate(d) || d < from || d > through || !Number.isSafeInteger(count) || count < 0 ||
        !Number.isSafeInteger(sum += count)) throw Error('Bad ' + name + ' daily count')
  }
  for (const [month, count] of Object.entries(past)) {
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || month >= from.slice(0, 7) ||
        !Number.isSafeInteger(count) || count < 0) throw Error('Bad ' + name + ' history')
  }
  return {from, through, days, past}
}

export function buildPage(asset = dataURL) {
  const snapshots = JSON.stringify({commits:snapshot('commits'), tokens:snapshot('tokens')})
  const notices = licenses.map(name => name + '.txt\n' + source('licenses/' + name + '.txt')).join('\n\n')
  return source('page.html')
    .replace('</body>', () => '<script type="text/plain" id="licenses">' + notices.replaceAll('<','&lt;') + '</script></body>')
    .replace('/*STYLES*/', () => styles.map(source).join('\n'))
    .replace('/*DATA*/', () => 'window.snapshots=' + snapshots + ';')
    .replace('/*GRASS*/', () => grass.map(source).join('\n;\n'))
    .replace('/*SCRIPTS*/', () => scripts.map(source).join('\n;\n'))
    .replace(/(?:assets|grass)\/[\w-][\w.-]*\.(?:mp4|png|avif|webp|bin|woff2|svg)\b/g,
      file => asset(file, readFileSync(join(root, file))))
}

if (process.argv[1] === import.meta.filename) {
  const html = buildPage()
  writeFileSync(join(root, 'index.html.tmp'), html, {mode:0o600})
  renameSync(join(root, 'index.html.tmp'), join(root, 'index.html'))
  console.log('Wrote index.html (' + Math.round(html.length / 1024) + ' KiB)')
}
