import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CardSearchResult } from '../../interfaces/card'
import type { CardApiAdapter } from './types'
import { CardCatalogService } from './cardCatalogService'

const memoryStorage = new Map<string, string>()

vi.stubGlobal('localStorage', {
  getItem: (key: string) => memoryStorage.get(key) ?? null,
  setItem: (key: string, value: string) => memoryStorage.set(key, value),
  removeItem: (key: string) => memoryStorage.delete(key),
})

afterEach(() => {
  memoryStorage.clear()
})

function createStorage(count = 0) {
  return {
    countCards: vi.fn().mockResolvedValue(count),
    searchCards: vi.fn().mockResolvedValue({
      cards: [],
      page: 1,
      pageSize: 24,
      totalCount: count,
      source: 'tcgdex',
    } satisfies CardSearchResult),
    saveCards: vi.fn().mockResolvedValue(undefined),
  }
}

describe('CardCatalogService', () => {
  it('uses the first source that responds successfully', async () => {
    const result: CardSearchResult = {
      cards: [],
      page: 1,
      pageSize: 24,
      source: 'tcgdex',
    }
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn().mockResolvedValue(result),
      getCard: vi.fn(),
    }
    const service = new CardCatalogService([adapter], createStorage())

    await expect(service.search('pikachu')).resolves.toEqual(result)
  })

  it('falls back to the next source when the first source fails', async () => {
    const result: CardSearchResult = {
      cards: [],
      page: 1,
      pageSize: 24,
      source: 'pokemon-tcg',
    }
    const failedAdapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn().mockRejectedValue(new Error('offline')),
      getCard: vi.fn(),
    }
    const fallbackAdapter: CardApiAdapter = {
      source: 'pokemon-tcg',
      searchCards: vi.fn().mockResolvedValue(result),
      getCard: vi.fn(),
    }
    const service = new CardCatalogService([failedAdapter, fallbackAdapter], createStorage())

    await expect(service.search('charizard')).resolves.toEqual(result)
  })

  it('reports all source failures clearly', async () => {
    const failedAdapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn().mockRejectedValue(new Error('TCGdex indisponivel')),
      getCard: vi.fn(),
    }
    const service = new CardCatalogService([failedAdapter], createStorage())

    await expect(service.search('mew')).rejects.toThrow('Nenhuma fonte disponivel')
  })

  it('uses the complete local catalog when it exists', async () => {
    const localResult: CardSearchResult = {
      cards: [],
      page: 2,
      pageSize: 24,
      totalCount: 48,
      source: 'tcgdex',
    }
    const storage = createStorage(48)
    storage.searchCards.mockResolvedValue(localResult)
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn(),
      getCard: vi.fn(),
    }
    const service = new CardCatalogService([adapter], storage)

    await expect(service.search('pikachu', 2, 24)).resolves.toEqual(localResult)
    expect(adapter.searchCards).not.toHaveBeenCalled()
  })

  it('persists every card from the complete source catalog', async () => {
    const card = {
      id: 'basep-1',
      name: 'Pikachu',
      localNumber: '1',
      language: 'en',
      types: [],
      source: 'tcgdex' as const,
      subtypes: [],
      nationalPokedexNumbers: [],
      evolvesTo: [],
      abilities: [],
      attacks: [],
      weaknesses: [],
      resistances: [],
      raw: { id: 'basep-1' },
    }
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn(),
      getCard: vi.fn(),
      listAllCards: vi.fn().mockResolvedValue([card]),
    }
    const storage = createStorage()
    const service = new CardCatalogService([adapter], storage)
    const progress = vi.fn()

    await expect(service.syncCompleteCatalog('en', progress)).resolves.toBe(1)
    expect(storage.saveCards).toHaveBeenCalledWith([card], progress)
  })

  it('passes the chosen language to TCGdex and avoids falling back to English sources', async () => {
    const result: CardSearchResult = {
      cards: [],
      page: 1,
      pageSize: 24,
      totalCount: 0,
      source: 'tcgdex',
    }
    const tcgdex: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn().mockResolvedValue(result),
      getCard: vi.fn(),
    }
    const pokemonTcg: CardApiAdapter = {
      source: 'pokemon-tcg',
      searchCards: vi.fn(),
      getCard: vi.fn(),
    }
    const service = new CardCatalogService([tcgdex, pokemonTcg], createStorage())

    await service.search('Pikachu', 1, 24, 'pt')

    expect(tcgdex.searchCards).toHaveBeenCalledWith('Pikachu', 1, 24, 'pt')
    expect(pokemonTcg.searchCards).not.toHaveBeenCalled()
  })

  it('caches card details separately for each language for up to one week', async () => {
    const card = {
      id: 'base1-1',
      name: 'Alakazam',
      localNumber: '1',
      language: 'pt',
      types: [],
      source: 'tcgdex' as const,
      subtypes: [],
      nationalPokedexNumbers: [],
      evolvesTo: [],
      abilities: [],
      attacks: [],
      weaknesses: [],
      resistances: [],
      raw: {},
    }
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn(),
      getCard: vi.fn().mockResolvedValue(card),
    }
    const service = new CardCatalogService([adapter], createStorage())

    await service.getCard('tcgdex', card.id, 'pt')
    await service.getCard('tcgdex', card.id, 'pt')
    await service.getCard('tcgdex', card.id, 'en')

    expect(adapter.getCard).toHaveBeenCalledTimes(2)
    expect(adapter.getCard).toHaveBeenNthCalledWith(1, card.id, 'pt')
    expect(adapter.getCard).toHaveBeenNthCalledWith(2, card.id, 'en')
  })
})
