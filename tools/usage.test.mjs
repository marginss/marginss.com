import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitHistory } from './state.mjs'
import { complete, retain, summarize } from './usage.mjs'

const from = '2026-01-01', through = '2026-12-31'
const totals = (uncachedInputTokens, cachedInputTokens, cacheCreationTokens, outputTokens) =>
  ({uncachedInputTokens, cachedInputTokens, cacheCreationTokens, outputTokens, reasoningTokens:outputTokens})
const summary = {
  sinceDay:from, untilDay:through, readAt:'2026-12-31T10:00:00Z', sources:[{status:'ok'}, {status:'missing'}],
  buckets:[
    {day:through, provider:'codex', sourcePath:'/private', totals:totals(1, 20, 300, 4000)},
    {day:through, provider:'claude', totals:totals(5, 0, 0, 0)},
    {day:'2026-08-12', provider:'opencode', totals:totals(7, 0, 0, 0)},
  ],
}

test('add input, cache and output once, without reasoning or private fields', () => {
  assert.deepEqual(summarize(summary, from, through),
    {from, through, days:{[through]:4326, '2026-08-12':7}, capturedAt:Date.parse(summary.readAt)})
})

test('reject unexpected ranges and counts', () => {
  for (const change of [
    {sinceDay:'2026-12-01'},
    {buckets:[{day:'2025-12-31', totals:totals(1,0,0,0)}]}, {buckets:[{day:through, totals:totals(-1,0,0,0)}]},
    {buckets:[{day:through, totals:{}}]},
  ]) assert.throws(() => summarize({...summary, ...change}, from, through), JSON.stringify(change))
})

test('keep days that expire from T3, but accept its recent corrections', () => {
  const fresh = {from, through, days:{'2026-12-30':50}, capturedAt:2}
  const saved = {from, through:'2026-12-30', days:{'2026-08-12':7, '2026-12-30':60}, capturedAt:1}
  assert.deepEqual(retain(fresh, saved).days, {'2026-08-12':7, '2026-12-30':50})
  assert.deepEqual(retain(fresh, saved, false).days, saved.days)
  assert.equal(complete(summary), true)
  assert.equal(complete({sources:[{status:'partial'}]}), false)
  assert.equal(complete({sources:[{status:'ok', refreshing:true}]}), false)
  // The old year stays on record at New Year, including counts still being corrected.
  const next = {from, through:'2027-01-01', days:{'2026-12-30':55, '2027-01-01':1}, capturedAt:3}
  const all = retain(next, saved).days
  assert.deepEqual(splitHistory(all, '2027-01-01'), {days:{'2027-01-01':1}, past:{'2026-08':7, '2026-12':55}})
  assert.deepEqual(retain(fresh, null), fresh)
})
