import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { sign } from 'node:crypto'
import { decode, endpoint, maxBytes, signingContext } from '../deploy/snapshot.mjs'

export async function publish(text, key, send = fetch) {
  const { capturedAt } = decode(text)
  const age = Date.now() - capturedAt
  if (text.length > maxBytes || age < -60_000 || age > 10 * 60_000) {
    throw new Error('Refusing to publish an oversized or expired report')
  }
  const signature = sign(null, Buffer.from(signingContext + text), key).toString('base64')
  const response = await send(endpoint, {
    method:'PUT', redirect:'error', credentials:'omit', signal:AbortSignal.timeout(15000),
    headers:{'Content-Type':'application/json','X-Victus-Signature':signature},
    body:text,
  })
  if (response.status !== 204) throw new Error('Cloudflare rejected update (HTTP ' + response.status + ')')
}

if (process.argv[1] === import.meta.filename) {
  const text = readFileSync(join(homedir(), '.local/state/marginss/tokens.json'), 'utf8')
  const key = readFileSync(join(process.env.CREDENTIALS_DIRECTORY, 'usage.pem'))
  await publish(text, key)
  console.log('Token totals synced')
}
