import { decode, endpoint, maxBytes, signingContext } from './snapshot.mjs'

const security = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self'",
}
const result = (status, extra) => new Response(null, {
  status, headers: { ...security, 'Cache-Control': 'no-store', ...extra },
})
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0))
const encoder = new TextEncoder()

async function ingest(request, env) {
  const signature = request.headers.get('X-Victus-Signature')
  if (!signature || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) return result(401)
  if (request.headers.get('Content-Type') !== 'application/json' ||
      request.headers.has('Content-Encoding')) return result(415)
  const size = Number(request.headers.get('Content-Length'))
  if (!Number.isSafeInteger(size) || size <= 0) return result(411)
  if (size > maxBytes) return result(413)
  const text = await request.text()
  const key = await crypto.subtle.importKey('spki', bytes(env.VICTUS_PUBLIC_KEY), 'Ed25519', false, ['verify'])
  if (!await crypto.subtle.verify('Ed25519', key, bytes(signature), encoder.encode(signingContext + text))) {
    return result(401)
  }
  let report
  try { report = decode(text) } catch { return result(400) }
  const age = Date.now() - report.capturedAt
  if (age < -60_000 || age > 10 * 60_000) return result(400)
  // A delayed request or a replay can never replace a newer snapshot.
  const write = await env.DB.prepare(
    'INSERT INTO token_snapshots(year,captured_at,snapshot) VALUES(?,?,?) ' +
    'ON CONFLICT(year) DO UPDATE SET captured_at=excluded.captured_at,snapshot=excluded.snapshot ' +
    'WHERE excluded.captured_at > token_snapshots.captured_at'
  ).bind(Number(report.from.slice(0,4)), report.capturedAt, text).run()
  return result(write.meta.changes === 1 ? 204 : 409)
}

async function tokens(request, env, ctx) {
  // All requests share one short-lived edge entry per location.
  const cache = globalThis.caches?.default
  if (request.method === 'PUT') {
    const response = await ingest(request, env)
    if (response.ok && cache) ctx.waitUntil(cache.delete(endpoint))
    return response
  }
  if (!['GET','HEAD'].includes(request.method)) return result(405, { Allow: 'GET, HEAD, PUT' })
  let response = await cache?.match(endpoint)
  if (!response) {
    const row = await env.DB.prepare('SELECT snapshot FROM token_snapshots ORDER BY year DESC LIMIT 1').first()
    if (!row) return result(503)
    // Validate again on output. An unexpected column or private field is never served.
    const data = decode(row.snapshot)
    response = Response.json(data, { headers: {
      ...security, 'Cache-Control': 'public, max-age=15, must-revalidate',
      'Cross-Origin-Resource-Policy': 'same-origin',
    } })
    if (cache) ctx.waitUntil(cache.put(endpoint, response.clone()))
  }
  return request.method === 'HEAD' ? new Response(null, {headers:response.headers}) : response
}

// Keep Safari video seeking functional when the asset binding sends a full file.
async function partial(response, headers, range) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
  if (!match || (!match[1] && !match[2])) return null
  const body = await response.arrayBuffer()
  const size = body.byteLength
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (start > end) return result(416, { 'Content-Range': 'bytes */' + size })
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
  headers.set('Content-Length', String(end - start + 1))
  return new Response(body.slice(start, end + 1), { status: 206, headers })
}

async function serve(request, env, url) {
  let path = url.pathname
  if (path === '/') path = '/index.html'
  if (path === '/meadow' || path === '/meadow/') path = '/meadow/index.html'
  if (path === '/favicon.ico' || path === '/apple-touch-icon.png') path = '/meadow' + path
  // Do not turn a client-supplied path into an absolute URL or forward cookies.
  url.pathname = path
  url.search = ''
  const document = path.endsWith('.html')
  const validator = new Headers()
  if (!document) {
    for (const header of ['If-None-Match','If-Modified-Since','Range','If-Range']) {
      if (request.headers.has(header)) validator.set(header, request.headers.get(header))
    }
  }
  const asset = await env.ASSETS.fetch(url.toString(), {method:request.method, headers:validator})
  const headers = new Headers(asset.headers)
  for (const [name,value] of Object.entries(security)) headers.set(name,value)
  const hashed = /^\/assets\/.+\.[0-9a-f]{16}\.[a-z0-9]+$/.test(path)
  headers.set('Cache-Control', hashed && asset.ok ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate')
  if (document && asset.ok) {
    // Cloudflare adds its browser check after the Worker. It copies the CSP
    // nonce to its own script. Issue a new one with each HTML response.
    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))))
    const csp = security['Content-Security-Policy'].replace("script-src 'self'", "script-src 'self' 'nonce-" + nonce + "'")
    headers.set('Content-Security-Policy', csp)
    headers.set('Cache-Control', 'private, no-store, must-revalidate')
    headers.delete('ETag')
  }
  if (path.endsWith('.mp4') && asset.ok) {
    headers.set('Accept-Ranges', 'bytes')
    const range = request.headers.get('Range')
    if (range && request.method === 'GET' && asset.status === 200) {
      const part = await partial(asset.clone(), headers, range)
      if (part) return part
    }
  }
  return new Response(asset.body,{status:asset.status,headers})
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (url.hostname === 'www.marginss.com' || url.protocol !== 'https:') {
      if (!['GET','HEAD'].includes(request.method)) return result(403)
      url.protocol = 'https:'
      url.host = 'marginss.com'
      return Response.redirect(url,301)
    }
    if (url.origin !== 'https://marginss.com') return result(404)
    if (url.pathname === '/api/tokens') {
      try { return await tokens(request,env,ctx) } catch { return result(503) }
    }
    if (!['GET','HEAD'].includes(request.method)) return result(405,{Allow:'GET, HEAD'})
    if (url.pathname === '/index.html' || url.pathname === '/meadow/' || url.pathname === '/meadow/index.html') {
      url.pathname = url.pathname === '/index.html' ? '/' : '/meadow'
      return Response.redirect(url,301)
    }
    return serve(request,env,url)
  },
}
