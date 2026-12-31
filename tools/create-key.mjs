import { generateKeyPairSync, createPrivateKey, createPublicKey } from 'node:crypto'
import { mkdirSync, writeFileSync, readFileSync, lstatSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Only the verification key goes in the Worker's configuration.
const dir = join(homedir(), '.config/marginss')
const path = join(dir, 'usage.pem')
mkdirSync(dir, { recursive: true, mode: 0o700 })
if (!existsSync(path)) {
  const { privateKey } = generateKeyPairSync('ed25519')
  writeFileSync(path, privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx', mode: 0o600 })
}
const stat = lstatSync(path)
if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077)) {
  throw new Error('The signing key must be an owner-only file')
}
const key = createPrivateKey(readFileSync(path))
if (key.asymmetricKeyType !== 'ed25519') throw new Error('Wrong key type')
console.log(createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64'))
