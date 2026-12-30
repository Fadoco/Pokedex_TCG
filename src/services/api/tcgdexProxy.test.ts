import { describe, expect, it, vi } from 'vitest'
import { handleTcgDexCatalogProxy } from '../../../functions/_shared/tcgdexProxy'

describe('TCGdex conditional proxy', () => {
  it('only forwards the supported catalog endpoint and language', async () => {
    const fetcher = vi.fn<typeof fetch>()

    const response = await handleTcgDexCatalogProxy(
      new Request('https://carddex.example/api/tcgdex/xx/cards'),
      'xx/cards',
      fetcher,
    )

    expect(response.status).toBe(404)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('forwards the browser validator and preserves an upstream 304 response', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 304, headers: { ETag: '"catalog-v2"' } }),
    )

    const response = await handleTcgDexCatalogProxy(
      new Request('https://carddex.example/api/tcgdex/pt/cards', {
        headers: { 'If-None-Match': '"catalog-v1"' },
      }),
      'pt/cards',
      fetcher,
    )

    expect(fetcher).toHaveBeenCalledWith(
      'https://api.tcgdex.net/v2/pt/cards',
      expect.objectContaining({ headers: expect.objectContaining({}) }),
    )
    const requestHeaders = fetcher.mock.calls[0]?.[1]?.headers
    expect(requestHeaders).toBeInstanceOf(Headers)
    if (requestHeaders instanceof Headers) {
      expect(requestHeaders.get('If-None-Match')).toBe('"catalog-v1"')
    }
    expect(response.status).toBe(304)
    expect(response.headers.get('ETag')).toBe('"catalog-v2"')
  })

  it('forwards HEAD revision checks without returning a response body', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 200, headers: { ETag: '"catalog-v2"', 'Content-Length': '4096' } }),
    )
    const response = await handleTcgDexCatalogProxy(
      new Request('https://carddex.example/api/tcgdex/pt/cards', { method: 'HEAD' }),
      'pt/cards',
      fetcher,
    )

    expect(fetcher).toHaveBeenCalledWith(
      'https://api.tcgdex.net/v2/pt/cards',
      expect.objectContaining({ method: 'HEAD' }),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('ETag')).toBe('"catalog-v2"')
    expect(response.headers.get('Content-Length')).toBe('4096')
    expect(await response.text()).toBe('')
  })
})
