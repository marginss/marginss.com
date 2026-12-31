// Copy the latest synced counts into the fallback bundled with a release.
import { join } from 'node:path'
import { readState, writeAtomic } from './state.mjs'

const {from, through, days, commits, past} = readState('tokens.json')
if (!commits) throw new Error('Commit counts have not synced yet')
for (const [name, counts] of Object.entries({tokens:days, commits})) {
  writeAtomic(join(import.meta.dirname, '../data', name + '.json'), {from, through, days:counts, past:past[name]}, 2)
}
