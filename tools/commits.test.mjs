import { test } from 'node:test'
import assert from 'node:assert/strict'
import { collectContributions, parseCalendar } from './commits.mjs'

const calendar = counts => Object.entries(counts).map(([day, n], i) =>
  `<td data-date="${day}" id="c-${i}" data-level="1"></td><tool-tip for="c-${i}">${n ? n.toLocaleString('en-US') : 'No'} contribution${n === 1 ? '' : 's'} on x.</tool-tip>`).join('')

test('an empty new year is valid, but a missing calendar is not', () => {
  assert.deepEqual(parseCalendar(calendar({'2027-01-01':0}), '2027-01-01', '2027-01-01'), {})
  assert.throws(() => parseCalendar('<html></html>', '2026-01-01', '2026-01-05'), /changed/)
})

test('every year is read and totals match the calendar', async () => {
  const last = Object.fromEntries(Array.from({length:365}, (_, i) =>
    [new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), 0]))
  last['2026-12-24'] = 1234
  const counts = {...last, '2027-01-01':3, '2027-01-02':1, '2027-01-03':0}
  const opened = []
  const load = async url => {
    opened.push(url)
    const year = /from=(\d{4})/.exec(url)[1]
    return calendar(Object.fromEntries(Object.entries(counts).filter(([day]) => day.startsWith(year))))
  }
  assert.deepEqual(await collectContributions({through:'2027-01-03', load}),
    {through:'2027-01-03', days:{'2026-12-24':1234, '2027-01-01':3, '2027-01-02':1}})
  assert.equal(opened.length, 2)
})
