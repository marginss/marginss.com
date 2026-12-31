import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import worker from '../deploy/worker.mjs'
import { endpoint, signingContext } from '../deploy/snapshot.mjs'
import { publish } from './publish.mjs'

const now = Date.parse('2026-12-30T23:30:00Z')
const report = {
  from:'2026-01-01', through:'2026-12-31',
  days:{'2026-12-30':12345678901, '2026-12-31':42}, capturedAt:now,
  commits:{'2026-12-30':3}, past:{tokens:{'2025-12':9}, commits:{}},
}

function fixture(t) {
  t.mock.method(Date, 'now', () => now)
  const {privateKey, publicKey} = generateKeyPairSync('ed25519')
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(readFileSync(new URL('../deploy/schema.sql', import.meta.url), 'utf8'))
  const env = {
    VICTUS_PUBLIC_KEY: publicKey.export({format:'der', type:'spki'}).toString('base64'),
    DB: {
      prepare(sql) {
        const stmt = db.prepare(sql)
        return {
          first: () => stmt.get(),
          bind: (...args) => ({run: () => ({meta:stmt.run(...args)})}),
        }
      },
    },
  }
  function send(url = endpoint, options = {}) {
    const request = new Request(url, options)
    // A real fetch transport sets the length before the Worker sees the request.
    if (options.body) request.headers.set('Content-Length', Buffer.byteLength(options.body))
    return worker.fetch(request, env)
  }
  function put(data, key = privateKey) {
    const body = JSON.stringify(data)
    const signature = sign(null, Buffer.from(signingContext + body), key).toString('base64')
    return send(endpoint, {method:'PUT', body, headers:{
      'Content-Type':'application/json', 'X-Victus-Signature':signature,
    }})
  }
  return {db, privateKey, send, put}
}

test('publisher to D1 to public snapshot, without credentials or metadata in the response', async t => {
  const {send, put, privateKey} = fixture(t)
  assert.equal((await send()).status, 503)
  await publish(JSON.stringify(report), privateKey, (url, opts) => {
    assert.equal(url, 'https://marginss.com/api/tokens')
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.credentials, 'omit')
    return send(url, opts)
  })
  const response = await send()
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), report)
  assert.equal(response.headers.has('X-Victus-Signature'), false)
  assert.equal((await send(endpoint, {method:'HEAD'})).body, null)
  const newer = {...report, days:{...report.days, '2026-12-31':43}, capturedAt:now+1}
  assert.equal((await put(newer)).status, 204)
  assert.equal((await put(newer)).status, 409)
  assert.equal((await put(report)).status, 409)
  assert.deepEqual(await (await send()).json(), newer)
})

test('reject unsigned, untrusted, stale, future, malformed or non-public updates', async t => {
  const {send, put, privateKey} = fixture(t)
  assert.equal((await send(endpoint, {method:'PUT'})).status, 401)
  assert.equal((await put(report, generateKeyPairSync('ed25519').privateKey)).status, 401)
  const extra = {...report, project:'private'}
  let sent = false
  await assert.rejects(publish(JSON.stringify(extra), privateKey, () => { sent = true }))
  assert.equal(sent, false)
  for (const changes of [
    extra, {capturedAt:now-601000}, {capturedAt:now+61000},
    {through:'2026-12-30'}, {from:'2025-01-01'},
    {days:{'2026-02-29':1}}, {days:{'2025-12-31':1}}, {days:{'2027-01-01':1}},
    {commits:null}, {commits:{'2027-01-01':1}}, {commits:{'2026-12-31':-1}}, {providers:{codex:1}},
    {past:null}, {past:{tokens:{}}}, {past:{tokens:{'2026-01':1}, commits:{}}}, {past:{tokens:{'2025-13':1}, commits:{}}},
    {days:{'2026-12-31':-1}}, {days:{'2026-12-31':1.5}},
  ]) {
    assert.equal((await put({...report,...changes})).status, 400, JSON.stringify(changes))
  }
  assert.equal((await send()).status, 503)
})

test('fail closed when a stored snapshot contains unexpected fields', async t => {
  const {db, send} = fixture(t)
  db.prepare('INSERT INTO token_snapshots VALUES(?,?,?)').run(2026, now, JSON.stringify({...report, project:'private'}))
  const response = await send()
  assert.equal(response.status, 503)
  assert.equal(await response.text(), '')
})

const origin = 'https://marginss.com'
function asset(path, headers = {}) {
  const ASSETS = {
    fetch(url) {
      const {pathname} = new URL(url)
      return new Response(pathname.endsWith('.mp4') ? '0123456789' : pathname)
    },
  }
  return worker.fetch(new Request(new URL(path, origin), {headers}), {ASSETS})
}

test('portfolio and Meadow have distinct canonical URLs and revalidate their documents', async () => {
  for (const [path, file] of [['/', '/index.html'], ['/meadow','/meadow/index.html']]) {
    const response = await asset(path)
    assert.equal(await response.text(), file)
    assert.match(response.headers.get('Cache-Control'), /must-revalidate/)
    assert.match(response.headers.get('Cache-Control'), /no-store/)
    const csp = response.headers.get('Content-Security-Policy')
    assert.match(csp, /script-src 'self' 'nonce-[A-Za-z0-9+/]{24}';/)
    assert.notEqual((await asset(path)).headers.get('Content-Security-Policy'), csp)
  }
  for (const [path, canonical] of [
    ['/index.html','/'], ['/meadow/','/meadow'], ['/meadow/index.html','/meadow'],
    ['https://www.marginss.com/meadow?x=1', '/meadow?x=1'],
  ]) {
    const response = await asset(path)
    assert.equal(response.status, 301)
    assert.equal(response.headers.get('Location'), origin + canonical)
  }
  const hashed = await asset('/assets/site.0123456789abcdef.css')
  assert.match(hashed.headers.get('Cache-Control'), /immutable/)
  assert.doesNotMatch((await asset('/meadow/home.css')).headers.get('Cache-Control'), /immutable/)
})

test('video seeking works when the asset binding returns a full response', async () => {
  const path = '/meadow/previews/clip.mp4'
  const part = await asset(path, {Range:'bytes=2-5'})
  assert.equal(part.status, 206)
  assert.equal(part.headers.get('Content-Range'), 'bytes 2-5/10')
  assert.equal(part.headers.get('Content-Length'), '4')
  assert.equal(await part.text(), '2345')
  assert.equal(await (await asset(path, {Range:'bytes=-2'})).text(), '89')
  const out = await asset(path, {Range:'bytes=11-'})
  assert.equal(out.status, 416)
  assert.equal(out.headers.get('Content-Range'), 'bytes */10')
})
