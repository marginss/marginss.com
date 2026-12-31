// Ask the local T3 Code server for the same summary its usage screen shows.
// Only daily totals leave this module.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { berlin, addDays, readState, writeState } from './state.mjs'

const counted = ['uncachedInputTokens', 'cachedInputTokens', 'cacheCreationTokens', 'outputTokens']
// T3 keeps 92 days of transcripts. Freeze days well before they start to expire.
const settledAfter = 80
const since = '2020-01-01'

export function summarize(summary, from, through) {
  const capturedAt = Date.parse(summary?.readAt)
  if (summary?.sinceDay !== from || summary.untilDay !== through || !Array.isArray(summary.buckets) ||
      !Array.isArray(summary.sources) || !Number.isSafeInteger(capturedAt)) throw new Error('Unexpected T3 usage summary')
  const days = {}
  for (const {day, totals} of summary.buckets) {
    if (!(day >= from && day <= through)) throw new Error('T3 usage outside the requested range')
    // Reasoning tokens are a subset of output tokens.
    for (const field of counted) {
      if (!Number.isSafeInteger(totals?.[field]) || totals[field] < 0) throw new Error('Invalid T3 usage count')
      days[day] = (days[day] ?? 0) + totals[field]
    }
    if (!Number.isSafeInteger(days[day])) throw new Error('Invalid T3 daily total')
  }
  return {from, through, days, capturedAt}
}

// T3 can miss files it could not read this time, or still be reading them.
export const complete = summary =>
  summary.sources.every(s => !s.refreshing && ['ok', 'missing'].includes(s.status))

// Recent days follow T3, including corrections. Older days never shrink, and
// after an incomplete read no day does.
export function retain(fresh, saved, whole = true) {
  if (!saved) return fresh
  const cutoff = whole ? addDays(fresh.through, -settledAfter) : addDays(fresh.through, 1)
  const days = {...fresh.days}
  for (const [day, n] of Object.entries(saved.days)) {
    if (day < cutoff && n > (days[day] ?? 0)) days[day] = n
  }
  return {...fresh, days}
}

export function requestSummary({origin, token, from, through, timeout = 60_000}) {
  const url = new URL('/ws?orchestrationProtocol=2', origin)
  if (url.hostname !== '127.0.0.1') throw new Error('T3 must be on this computer')
  url.protocol = 'ws:'
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, {headers:{Authorization:'Bearer ' + token}})
    const timer = setTimeout(() => finish(new Error('T3 did not answer in time')), timeout)
    function finish(error, value) {
      clearTimeout(timer)
      socket.close()
      error ? reject(error) : resolve(value)
    }
    socket.onerror = () => finish(new Error('Could not connect to T3. It may be closed, or the token expired.'))
    socket.onclose = () => finish(new Error('T3 closed the connection'))
    socket.onopen = () => socket.send(JSON.stringify({
      _tag:'Request', id:'1', tag:'server.getUsageSummary', headers:[],
      payload:{sinceDay:from, untilDay:through, timeZone:'Europe/Berlin', awaitRefresh:true},
    }))
    socket.onmessage = ({data}) => {
      try {
        for (const message of [JSON.parse(data)].flat()) {
          if (message._tag !== 'Exit') continue
          if (message.exit?._tag !== 'Success') return finish(new Error('T3 refused the usage request'))
          return finish(null, message.exit.value)
        }
      } catch { finish(new Error('Invalid answer from T3')) }
    }
  })
}

export async function collectTokens() {
  const token = readFileSync(process.env.CREDENTIALS_DIRECTORY
    ? join(process.env.CREDENTIALS_DIRECTORY, 't3-usage.token')
    : join(homedir(), '.config/marginss/t3-usage.token'), 'utf8').trim()
  const {port} = JSON.parse(readFileSync(join(homedir(), '.t3/userdata/server-runtime.json'), 'utf8'))
  const through = berlin.format(new Date())
  const summary = await requestSummary({origin:'http://127.0.0.1:' + Number(port), token, from:since, through})
  const result = retain(summarize(summary, since, through), readState('usage.json'), complete(summary))
  writeState('usage.json', result)
  return result
}
