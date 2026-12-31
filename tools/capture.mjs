// Combine T3's token totals with the latest commit counts for the publisher.
import { snapshot } from '../deploy/snapshot.mjs'
import { readState, splitHistory, writeState } from './state.mjs'
import { collectTokens } from './usage.mjs'

const { days: usage, through, capturedAt } = await collectTokens()
const from = through.slice(0, 4) + '-01-01'
const tokens = splitHistory(usage, from)
const report = {from, through, days:tokens.days, capturedAt}
const github = readState('commits.json')
if (github && github.through <= through) {
  const commits = splitHistory(github.days, from)
  report.commits = commits.days
  report.past = {tokens:tokens.past, commits:commits.past}
}
writeState('tokens.json', snapshot(report))
