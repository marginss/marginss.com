// Copy the daily totals of the public GitHub contribution calendar, so the chart
// always matches the profile. Private work appears as bare counts, and only if
// the owner shows private contributions there. State keeps its original name.
import { berlin, writeState } from './state.mjs'

const user = 'marginss'
const joined = 2026
const integer = text => Number(text.replaceAll(',', ''))

export function parseCalendar(html, from, through) {
  const dates = new Map()
  for (const [cell] of html.matchAll(/<td\b[^>]*\bdata-date=[^>]*>/g)) {
    const day = /\bdata-date="(\d{4}-\d{2}-\d{2})"/.exec(cell)?.[1]
    const id = /\bid="([^"]+)"/.exec(cell)?.[1]
    if (day && id) dates.set(id, day)
  }
  const active = {}
  let seen = 0
  for (const [, id, text] of html.matchAll(/<tool-tip\b[^>]*\bfor="([^"]+)"[^>]*>([^<]*)</g)) {
    const day = dates.get(id)
    const count = /^\s*(No|[\d,]+) contributions?\b/.exec(text)?.[1]
    if (!day || !count || day < from || day > through) continue
    seen++
    if (count !== 'No') active[day] = integer(count)
  }
  const expected = Math.round((Date.parse(through) - Date.parse(from)) / 86400000) + 1
  // GitHub's calendar can start the new day a little after Berlin does.
  if (seen < expected - 1) throw new Error('GitHub changed its contribution calendar')
  return active
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers:{'Accept-Language':'en-US', 'X-Requested-With':'XMLHttpRequest', 'User-Agent':'activity-chart'},
    signal:AbortSignal.timeout(20000),
  })
  if (!response.ok) throw new Error('GitHub returned HTTP ' + response.status)
  return response.text()
}

export async function collectContributions({through = berlin.format(new Date()), load = fetchText} = {}) {
  const days = {}
  for (let year = joined; year <= Number(through.slice(0, 4)); year++) {
    const from = year + '-01-01'
    const to = through < year + '-12-31' ? through : year + '-12-31'
    Object.assign(days, parseCalendar(await load(
      `https://github.com/users/${user}/contributions?from=${from}&to=${to}`), from, to))
  }
  return {through, days}
}

if (process.argv[1] === import.meta.filename) {
  const result = await collectContributions()
  writeState('commits.json', result)
  console.log(Object.values(result.days).reduce((a, b) => a + b, 0) + ' contributions through ' + result.through)
}
