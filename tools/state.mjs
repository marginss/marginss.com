// Small private files shared by the two collectors and the publisher.
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const berlin = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Berlin'})
export const addDays = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)
// Daily counts for the current year, monthly totals for the years before it.
export function splitHistory(all, from) {
  const days = {}, past = {}
  for (const day of Object.keys(all).sort()) {
    if (day >= from) days[day] = all[day]
    else past[day.slice(0, 7)] = (past[day.slice(0, 7)] ?? 0) + all[day]
  }
  return {days, past}
}
const directory = join(homedir(), '.local/state/marginss')

export function readState(name) {
  try { return JSON.parse(readFileSync(join(directory, name), 'utf8')) } catch (error) {
    if (error.code === 'ENOENT') return null
    throw new Error('Unreadable ' + name)
  }
}
export function writeAtomic(path, value, space) {
  const staging = path + '.' + process.pid
  try {
    writeFileSync(staging, JSON.stringify(value, null, space), {mode:0o600, flag:'wx'})
    renameSync(staging, path)
  } finally { rmSync(staging, {force:true}) }
}
export const writeState = (name, value) => writeAtomic(join(directory, name), value)
