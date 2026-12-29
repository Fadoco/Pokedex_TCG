import { afterEach, describe, expect, it, vi } from 'vitest'
import { Capacitor } from '@capacitor/core'
import { TcgDexAdapter } from './tcgdexAdapter'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('TcgDexAdapter', () => {
  it('reuses one localized brief catalog for search and sync operations', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [
        { id: 'base1-25', localId: '25', name: 'Pikachu' },
        { id: 'base1-1', localId: '1', name: 'Alakazam' },
      ],
    } satisfies Partial<Response>)
    vi.stubGlobal('fetch', fetchMock)
    const adapter = new TcgDexAdapter()

    const numberSearch = await adapter.searchCards('025', 1, 24, 'en')
    const nameSearch = await adapter.searchCards('pika', 1, 24, 'en')
    const portugueseSearch = await adapter.searchCards('Pikachu', 1, 24, 'pt')

    expect(numberSearch.cards[0].id).toBe('base1-25')
    expect(nameSearch.totalCount).toBe(1)
    expect(portugueseSearch.cards[0].language).toBe('pt')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenNthCalledWith(2, 'https://api.tcgdex.net/v2/pt/cards')
  })

  it('rejects malformed catalog payloads instead of failing during filtering', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [{ id: 'missing-name' }],
    } satisfies Partial<Response>))
    const adapter = new TcgDexAdapter()

    await expect(adapter.searchCards('Pikachu', 1, 24)).rejects.toThrow('formato invalido')
  })

  it('uses the upstream TCGdex URL for production native apps', async () => {
    vi.stubEnv('PROD', true)
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [{ id: 'base1-25', localId: '25', name: 'Pikachu' }],
    } satisfies Partial<Response>)
    vi.stubGlobal('fetch', fetchMock)

    await new TcgDexAdapter().listAllCards('pt')

    expect(fetchMock).toHaveBeenCalledWith('https://api.tcgdex.net/v2/pt/cards')
  })

  it('keeps the same-origin proxy for production web builds', async () => {
    vi.stubEnv('PROD', true)
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false)
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [{ id: 'base1-25', localId: '25', name: 'Pikachu' }],
    } satisfies Partial<Response>)
    vi.stubGlobal('fetch', fetchMock)

    await new TcgDexAdapter().listAllCards('pt')

    expect(fetchMock).toHaveBeenCalledWith('/api/tcgdex/pt/cards')
  })

  it('uses the upstream TCGdex API for GitHub Pages web builds', async () => {
    vi.stubEnv('PROD', true)
    vi.stubEnv('VITE_TCGDEX_DIRECT_API', 'true')
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false)
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [{ id: 'base1-25', localId: '25', name: 'Pikachu' }],
      headers: new Headers(),
    } satisfies Partial<Response>)
    vi.stubGlobal('fetch', fetchMock)

    await new TcgDexAdapter().syncCatalog('pt', '"catalog-v1"')

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.tcgdex.net/v2/pt/cards',
      expect.objectContaining({ cache: 'no-store' }),
    )
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).has('If-None-Match')).toBe(false)
  })

  it('reports an HTML or invalid JSON response as a source configuration error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError(`Unexpected token '<'`)
      },
    } satisfies Partial<Response>))

    await expect(new TcgDexAdapter().listAllCards('pt')).rejects.toThrow('nao e JSON')
  })
})
