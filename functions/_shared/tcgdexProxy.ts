import { isCatalogLanguage } from '../../src/interfaces/catalogLanguage'

export async function handleTcgDexCatalogProxy(
  request: Request,
  path: string | string[] | undefined,
  fetcher: typeof fetch = fetch,
) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 })
  const segments = (Array.isArray(path) ? path.join('/') : path ?? '').split('/').filter(Boolean)
  if (segments.length !== 2 || !isCatalogLanguage(segments[0]) || segments[1] !== 'cards') {
    return new Response('Not found', { status: 404 })
  }

  const headers = new Headers()
  if (request.method === 'GET') headers.set('Accept', 'application/json')
  const ifNoneMatch = request.headers.get('If-None-Match')
  if (ifNoneMatch) headers.set('If-None-Match', ifNoneMatch)

  let upstream: Response
  try {
    upstream = await fetcher(`https://api.tcgdex.net/v2/${segments[0]}/cards`, {
      method: request.method,
      headers,
    })
  } catch {
    return new Response('TCGdex is temporarily unavailable', { status: 502 })
  }

  const responseHeaders = new Headers()
  const contentType = upstream.headers.get('Content-Type')
  const etag = upstream.headers.get('ETag')
  if (contentType) responseHeaders.set('Content-Type', contentType)
  if (etag) responseHeaders.set('ETag', etag)
  const contentLength = upstream.headers.get('Content-Length')
  if (contentLength) responseHeaders.set('Content-Length', contentLength)
  responseHeaders.set('Cache-Control', 'public, max-age=0, must-revalidate')
  const noBody = request.method === 'HEAD' || upstream.status === 304 || upstream.status === 204
  return new Response(noBody ? null : upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  })
}
