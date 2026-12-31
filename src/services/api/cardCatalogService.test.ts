import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CardSearchResult, CatalogCard } from '../../interfaces/card'
import { catalogLanguages } from '../../interfaces/catalogLanguage'
import type { CardApiAdapter } from './types'
import { CardCatalogService } from './cardCatalogService'

const memoryStorage = new Map<string, string>()

vi.stubGlobal('localStorage', {
  get length() { return memoryStorage.size },
  getItem: (key: string) => memoryStorage.get(key) ?? null,
  setItem: (key: string, value: string) => memoryStorage.set(key, value),
  removeItem: (key: string) => memoryStorage.delete(key),
  key: (index: number) => [...memoryStorage.keys()][index] ?? null,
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
    getCatalogStorageSummary: vi.fn().mockResolvedValue({ cardCount: 0, setCount: 0 }),
    removeCatalogLanguage: vi.fn().mockResolvedValue(undefined),
  }
}

function imageCard(language: string, image?: string): CatalogCard {
  return {
    id: 'base1-1',
    name: `Alakazam ${language}`,
    localNumber: '1',
    language,
    imageSmall: image,
    imageLarge: image,
    types: [],
    source: 'tcgdex',
    subtypes: [],
    nationalPokedexNumbers: [],
    evolvesTo: [],
    abilities: [],
    attacks: [],
    weaknesses: [],
    resistances: [],
    raw: {},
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

  it('searches online when a downloaded catalog has no matching cards', async () => {
    const remoteResult: CardSearchResult = {
      cards: [],
      page: 1,
      pageSize: 24,
      totalCount: 0,
      source: 'tcgdex',
    }
    const storage = createStorage(42)
    storage.searchCards.mockResolvedValue(remoteResult)
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn().mockResolvedValue(remoteResult),
      getCard: vi.fn(),
    }
    const service = new CardCatalogService([adapter], storage)

    await expect(service.search('new card')).resolves.toEqual(remoteResult)
    expect(adapter.searchCards).toHaveBeenCalledWith('new card', 1, 24, 'en')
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

  it('does not save a new revision marker when local persistence fails', async () => {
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
      listAllCards: vi.fn(),
      syncCatalog: vi.fn().mockResolvedValue({
        cards: [card],
        etag: '"catalog-1"',
        contentLength: '120',
        notModified: false,
      }),
    }
    const storage = createStorage()
    storage.saveCards.mockRejectedValue(new Error('database unavailable'))
    const service = new CardCatalogService([adapter], storage)

    await expect(service.syncCompleteCatalog('en')).rejects.toThrow('database unavailable')
    expect(memoryStorage.has('pokedex:tcgdex-etag:en')).toBe(false)
    expect(memoryStorage.has('pokedex:tcgdex-content-length:en')).toBe(false)
  })

  it('detects an unseen revision across downloaded languages', async () => {
    for (const { code } of catalogLanguages) {
      memoryStorage.set(`pokedex:tcgdex-etag:${code}`, '"catalog-1"')
    }
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn(),
      getCard: vi.fn(),
      getCatalogRevision: vi.fn(async (language) => ({
        etag: language === 'pt' ? '"catalog-2"' : '"catalog-1"',
        notModified: false,
      })),
    }
    const service = new CardCatalogService([adapter], createStorage(42))

    await expect(service.hasCatalogUpdates()).resolves.toBe(true)
    expect(adapter.getCatalogRevision).toHaveBeenCalledTimes(catalogLanguages.length)
  })

  it('reports the catalog as current when all downloaded revisions match', async () => {
    for (const { code } of catalogLanguages) {
      memoryStorage.set(`pokedex:tcgdex-etag:${code}`, '"catalog-1"')
    }
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn(),
      getCard: vi.fn(),
      getCatalogRevision: vi.fn(async () => ({
        etag: '"catalog-1"',
        notModified: false,
      })),
    }
    const service = new CardCatalogService([adapter], createStorage(42))

    await expect(service.hasCatalogUpdates()).resolves.toBe(false)
  })

  it('reports offline catalog counts for a selected language', async () => {
    const storage = createStorage()
    storage.getCatalogStorageSummary.mockResolvedValue({ cardCount: 120, setCount: 4 })
    const service = new CardCatalogService([], storage)

    await expect(service.getCatalogStorageSummary('pt')).resolves.toEqual({
      cardCount: 120,
      setCount: 4,
    })
    expect(storage.getCatalogStorageSummary).toHaveBeenCalledWith('pt')
  })

  it('removes only the selected language catalog and its local catalog caches', async () => {
    const storage = createStorage()
    const service = new CardCatalogService([], storage)
    memoryStorage.set('pokedex:card-search:en:pikachu:1:24', '{}')
    memoryStorage.set('pokedex:card-detail:tcgdex:en:base1-1', '{}')
    memoryStorage.set('pokedex:tcgdex-etag:en', 'etag')
    memoryStorage.set('pokedex:tcgdex-content-length:en', '100')
    memoryStorage.set('pokedex:card-search:pt:pikachu:1:24', '{}')
    memoryStorage.set('carddex:profile', '{}')

    await service.removeLocalCatalog('en')

    expect(storage.removeCatalogLanguage).toHaveBeenCalledWith('en')
    expect(memoryStorage.has('pokedex:card-search:en:pikachu:1:24')).toBe(false)
    expect(memoryStorage.has('pokedex:card-detail:tcgdex:en:base1-1')).toBe(false)
    expect(memoryStorage.has('pokedex:tcgdex-etag:en')).toBe(false)
    expect(memoryStorage.has('pokedex:tcgdex-content-length:en')).toBe(false)
    expect(memoryStorage.has('pokedex:card-search:pt:pikachu:1:24')).toBe(true)
    expect(memoryStorage.has('carddex:profile')).toBe(true)
  })

  it('uses the saved local catalog when TCGdex returns not-modified', async () => {
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn(),
      getCard: vi.fn(),
      listAllCards: vi.fn(),
      syncCatalog: vi.fn().mockResolvedValue({ cards: [], etag: '"catalog-1"', notModified: true }),
    }
    const storage = createStorage(42)
    const service = new CardCatalogService([adapter], storage)
    const progress = vi.fn()

    await expect(service.syncCompleteCatalog('en', progress)).resolves.toBe(42)

    expect(adapter.syncCatalog).toHaveBeenCalledWith('en', undefined)
    expect(storage.saveCards).not.toHaveBeenCalled()
    expect(progress).toHaveBeenCalledWith(42, 42)
    expect(memoryStorage.get('pokedex:tcgdex-etag:en')).toBe('"catalog-1"')
  })

  it('retries without a stale validator when the local catalog is empty', async () => {
    const card = {
      id: 'base1-1',
      name: 'Alakazam',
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
      raw: {},
    }
    memoryStorage.set('pokedex:tcgdex-etag:en', '"stale"')
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn(),
      getCard: vi.fn(),
      listAllCards: vi.fn(),
      syncCatalog: vi.fn()
        .mockResolvedValueOnce({ cards: [], etag: '"stale"', notModified: true })
        .mockResolvedValueOnce({ cards: [card], etag: '"fresh"', notModified: false }),
    }
    const storage = createStorage()
    const service = new CardCatalogService([adapter], storage)

    await expect(service.syncCompleteCatalog('en')).resolves.toBe(1)

    expect(adapter.syncCatalog).toHaveBeenNthCalledWith(1, 'en', '"stale"')
    expect(adapter.syncCatalog).toHaveBeenNthCalledWith(2, 'en')
    expect(storage.saveCards).toHaveBeenCalledWith([card], undefined)
    expect(memoryStorage.get('pokedex:tcgdex-etag:en')).toBe('"fresh"')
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

  it('bypasses a fresh detail cache when a market quote refresh is requested', async () => {
    const card = imageCard('en')
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn(),
      getCard: vi.fn().mockResolvedValue(card),
    }
    const service = new CardCatalogService([adapter], createStorage())

    await service.getCard('tcgdex', card.id)
    await service.getCard('tcgdex', card.id, 'en', { forceRefresh: true })

    expect(adapter.getCard).toHaveBeenCalledTimes(2)
  })

  it('does not hide forced refresh failures behind stale cached details', async () => {
    const card = imageCard('en')
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn(),
      getCard: vi.fn()
        .mockResolvedValueOnce(card)
        .mockRejectedValueOnce(new Error('Falha de rede')),
    }
    const service = new CardCatalogService([adapter], createStorage())

    await service.getCard('tcgdex', card.id)

    await expect(service.getCard('tcgdex', card.id, 'en', { forceRefresh: true }))
      .rejects.toThrow('Falha de rede')
  })

  it('uses an available local printing as an illustrative image in another language', async () => {
    const storage = {
      ...createStorage(),
      getPrintings: vi.fn().mockResolvedValue([{
        ...imageCard('pt', 'https://cards.test/alakazam-pt-small.webp'),
        imageLarge: 'https://cards.test/alakazam-pt-large.webp',
      }]),
    }
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn(),
      getCard: vi.fn(),
    }
    const service = new CardCatalogService([adapter], storage)

    await expect(service.findIllustrativeImage('tcgdex', 'base1-1', 'en')).resolves.toEqual({
      imageUrl: 'https://cards.test/alakazam-pt-small.webp',
      language: 'pt',
    })
    await expect(service.findIllustrativeImage('tcgdex', 'base1-1', 'en', 'large')).resolves.toEqual({
      imageUrl: 'https://cards.test/alakazam-pt-large.webp',
      language: 'pt',
    })
    expect(adapter.getCard).not.toHaveBeenCalled()
  })

  it('skips failed local image URLs and falls back to another printing', async () => {
    const printings = [
      {
        ...imageCard('pt', 'https://cards.test/alakazam-pt-small.webp'),
        imageLarge: 'https://cards.test/alakazam-pt-large.webp',
      },
      imageCard('fr', 'https://cards.test/alakazam-fr-small.webp'),
    ]
    const storage = {
      ...createStorage(),
      getPrintings: vi.fn().mockResolvedValue(printings),
    }
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn(),
      getCard: vi.fn(),
    }
    const service = new CardCatalogService([adapter], storage)

    await expect(service.findIllustrativeImage(
      'tcgdex',
      'base1-1',
      'en',
      'small',
      ['https://cards.test/alakazam-pt-small.webp', 'https://cards.test/alakazam-pt-large.webp'],
    )).resolves.toEqual({
      imageUrl: 'https://cards.test/alakazam-fr-small.webp',
      language: 'fr',
    })
    expect(adapter.getCard).not.toHaveBeenCalled()
  })

  it('checks other TCGdex languages until it finds an image', async () => {
    const storage = {
      ...createStorage(),
      getPrintings: vi.fn().mockResolvedValue([]),
    }
    const adapter: CardApiAdapter = {
      source: 'tcgdex',
      searchCards: vi.fn(),
      getCard: vi.fn(async (_id, language) => language === 'fr'
        ? {
          ...imageCard('fr', 'https://cards.test/alakazam-fr-small.webp'),
          imageLarge: 'https://cards.test/alakazam-fr-large.webp',
        }
        : null),
    }
    const service = new CardCatalogService([adapter], storage)

    await expect(service.findIllustrativeImage('tcgdex', 'base1-1', 'en')).resolves.toEqual({
      imageUrl: 'https://cards.test/alakazam-fr-small.webp',
      language: 'fr',
    })
    expect(adapter.getCard).toHaveBeenNthCalledWith(1, 'base1-1', 'pt')
    expect(adapter.getCard).toHaveBeenNthCalledWith(2, 'base1-1', 'fr')
  })

  it('does not search for alternate language images outside TCGdex', async () => {
    const storage = {
      ...createStorage(),
      getPrintings: vi.fn(),
    }
    const service = new CardCatalogService([], storage)

    await expect(service.findIllustrativeImage('pokemon-tcg', 'base1-1', 'en')).resolves.toBeNull()
    expect(storage.getPrintings).not.toHaveBeenCalled()
  })
})
