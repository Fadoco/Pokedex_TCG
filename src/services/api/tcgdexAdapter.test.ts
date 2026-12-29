import { afterEach, describe, expect, it, vi } from 'vitest'
import { TcgDexAdapter } from './tcgdexAdapter'

afterEach(() => vi.unstubAllGlobals())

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
})
