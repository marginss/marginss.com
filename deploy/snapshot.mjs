// Shared by collection, signing and the Worker. Keep this boundary small.
export const endpoint = 'https://marginss.com/api/tokens'
export const signingContext = 'PUT ' + endpoint + ' v1\n'
export const maxBytes = 24 * 1024
const berlin = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' })

function counts(input, from, through) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid daily counts')
  const clean = {}
  let total = 0
  for (const [day, n] of Object.entries(input)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < from || day > through ||
        !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day ||
        !Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(total += n)) {
      throw new Error('Invalid daily total')
    }
    clean[day] = n
  }
  return clean
}

function monthlyCounts(input, from) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid monthly counts')
  const clean = {}
  let total = 0
  for (const [month, n] of Object.entries(input)) {
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || month >= from.slice(0, 7) ||
        !Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(total += n)) throw new Error('Invalid monthly total')
    clean[month] = n
  }
  return clean
}

// days holds this year's token totals and commits the matching commit counts.
// past has one total per month for each earlier year.
export function snapshot({ from, through, days, capturedAt, commits, past }) {
  if (!Number.isSafeInteger(capturedAt) || capturedAt < 1 ||
      through !== berlin.format(capturedAt) || from !== through.slice(0, 4) + '-01-01') {
    throw new Error('Invalid capture range')
  }
  const clean = { from, through, days: counts(days, from, through), capturedAt }
  if (commits !== undefined) clean.commits = counts(commits, from, through)
  if (past !== undefined) {
    if (!past || Object.keys(past).some(key => !['tokens', 'commits'].includes(key))) throw new Error('Invalid history')
    clean.past = { tokens: monthlyCounts(past.tokens, from), commits: monthlyCounts(past.commits, from) }
  }
  return clean
}

// Require the canonical allowlisted representation on the wire and in storage.
export function decode(text) {
  const clean = snapshot(JSON.parse(text))
  if (text !== JSON.stringify(clean)) throw new Error('Unexpected snapshot fields')
  return clean
}
