import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CollectionSyncChange, UserCollectionItem } from '../interfaces/collection'
import { CollectionService } from './collectionService'

const storage = new Map<string, string>()
const items = new Map<string, UserCollectionItem>()
const syncChanges = new Map<string, CollectionSyncChange>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
})

const collectionStorage = {
  async listCollectionItems() {
    return [...items.values()]
  },
  async upsertCollectionItems(entries: UserCollectionItem[]) {
    entries.forEach((entry) => items.set(entry.key, entry))
  },
  async removeCollectionItem(key: string) {
    items.delete(key)
  },
  async queueCollectionSyncChanges(changes: CollectionSyncChange[]) {
    changes.forEach((change) => syncChanges.set(change.key, change))
  },
  async removeCollectionSyncChange(key: string, expectedUpdatedAt: string) {
    if (syncChanges.get(key)?.updatedAt === expectedUpdatedAt) syncChanges.delete(key)
  },
}

const item: Omit<UserCollectionItem, 'key' | 'updatedAt'> = {
  cardId: 'basep-1',
  source: 'tcgdex',
  language: 'en',
  name: 'Pikachu',
  cardNumber: '1',
  quantity: 2,
  condition: 'Near Mint',
  finish: 'Holo',
}

let service: CollectionService

beforeEach(() => {
  storage.clear()
  items.clear()
  syncChanges.clear()
  service = new CollectionService(collectionStorage)
})

afterEach(() => storage.clear())

describe('CollectionService', () => {
  it('loads filtered collection pages by cursor without repeating or skipping cards', async () => {
    await service.upsert({ ...item, cardId: 'card-1', name: 'Pikachu', quantity: 1 })
    await service.upsert({ ...item, cardId: 'card-2', name: 'Raichu', quantity: 3 })
    await service.upsert({ ...item, cardId: 'card-3', name: 'Bulbasaur', quantity: 2 })

    const firstPage = await service.search({
      query: 'a',
      condition: 'all',
      language: 'all',
      sort: 'name',
      pageSize: 1,
    })
    const secondPage = await service.search({
      query: 'a',
      condition: 'all',
      language: 'all',
      sort: 'name',
      cursor: firstPage.nextCursor,
      pageSize: 1,
    })
    const thirdPage = await service.search({
      query: 'a',
      condition: 'all',
      language: 'all',
      sort: 'name',
      cursor: secondPage.nextCursor,
      pageSize: 1,
    })

    expect(firstPage.items).toHaveLength(1)
    expect(firstPage.hasMore).toBe(true)
    expect(firstPage.items[0].name).toBe('Bulbasaur')
    expect(secondPage.items[0].name).toBe('Pikachu')
    expect(thirdPage.items[0].name).toBe('Raichu')
    expect(thirdPage.hasMore).toBe(false)
  })

  it('rejects a page cursor created for a different sort order', async () => {
    await service.upsert(item)

    await expect(service.search({
      sort: 'name',
      cursor: { sort: 'recent', value: new Date().toISOString(), key: 'tcgdex:en:basep-1' },
      pageSize: 1,
    })).rejects.toThrow('cursor de paginação')
  })

  it('returns collection totals and languages from the complete local collection', async () => {
    await service.upsert({ ...item, quantity: 2, language: 'en', purchasePrice: 10, purchaseCurrency: 'BRL' })
    await service.upsert({ ...item, cardId: 'pt-card', language: 'pt', quantity: 3, purchasePrice: 5, purchaseCurrency: 'USD' })

    expect(await service.getSummary()).toEqual({
      uniqueCount: 2,
      totalQuantity: 5,
      duplicateQuantity: 3,
      investedByCurrency: { BRL: 20, USD: 15 },
      languages: ['en', 'pt'],
    })
  })

  it('saves and updates a card by source, language, and original ID', async () => {
    await service.upsert(item)
    await service.upsert({ ...item, quantity: 4 })
    await service.upsert({ ...item, language: 'pt', name: 'Pikachu (PT)' })

    expect(await service.list()).toHaveLength(2)
    expect((await service.list()).find((entry) => entry.language === 'en')?.quantity).toBe(4)
  })

  it('rejects invalid quantities', async () => {
    await expect(service.upsert({ ...item, quantity: 0 })).rejects.toThrow('quantidade')
  })

  it('removes an item by key', async () => {
    const saved = await service.upsert(item)
    await service.remove(saved.key)

    expect(await service.list()).toEqual([])
    expect(syncChanges.get(saved.key)?.deleted).toBe(true)
  })

  it('queues the latest item contents for opt-in cloud sync', async () => {
    const saved = await service.upsert(item)

    expect(syncChanges.get(saved.key)).toMatchObject({ deleted: false, item: saved })
  })

  it('adds scanned copies without overwriting existing collection details', async () => {
    await service.upsert({
      ...item,
      quantity: 2,
      purchasePrice: 12,
      purchaseCurrency: 'BRL',
      notes: 'Manter anotação',
      storageLocation: 'Pasta 2',
    })
    const scannedCard = {
      id: item.cardId,
      name: item.name,
      localNumber: item.cardNumber,
      language: 'en',
      source: item.source,
      types: [],
      subtypes: [],
      nationalPokedexNumbers: [],
      evolvesTo: [],
      abilities: [],
      attacks: [],
      weaknesses: [],
      resistances: [],
      raw: {},
    } as const

    const added = await service.addCopies([scannedCard, scannedCard])

    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({
      quantity: 4,
      condition: 'Near Mint',
      finish: 'Holo',
      purchasePrice: 12,
      purchaseCurrency: 'BRL',
      notes: 'Manter anotação',
      storageLocation: 'Pasta 2',
    })
    expect(syncChanges.get(added[0].key)?.item).toEqual(added[0])
  })

  it('creates new collection entries from reviewed scanned cards with safe defaults', async () => {
    const scannedCard = {
      id: 'new-card',
      name: 'Snorlax',
      localNumber: '',
      language: 'en',
      source: 'tcgdex' as const,
      types: [],
      subtypes: [],
      nationalPokedexNumbers: [],
      evolvesTo: [],
      abilities: [],
      attacks: [],
      weaknesses: [],
      resistances: [],
      raw: {},
    }

    const added = await service.addCopies([scannedCard])

    expect(added[0]).toMatchObject({
      cardId: 'new-card',
      name: 'Snorlax',
      cardNumber: '',
      quantity: 1,
      condition: 'Near Mint',
      finish: 'Normal',
    })
  })

  it('applies remote items without creating another outgoing change', async () => {
    const remoteItem = { ...item, key: 'tcgdex:en:remote', updatedAt: '2025-01-01T00:00:00.000Z' }

    await service.applyRemoteItem(remoteItem)

    expect(await service.list()).toContainEqual(remoteItem)
    expect(syncChanges.has(remoteItem.key)).toBe(false)
  })

  it('exports escaped CSV rows with the expected collection fields', async () => {
    await service.upsert({ ...item, name: 'Pikachu "promo"' })

    const csv = await service.exportCsv()
    expect(csv).toContain('"Nome";"ID";"Fonte"')
    expect(csv).toContain('"Pikachu ""promo"""')
  })

  it('exports custom categories in the matching CSV column', async () => {
    await service.upsert({ ...item, rarity: 'Common', category: 'Trade' })

    const [headers, row] = (await service.exportCsv()).split('\r\n')
    const headerCells = headers.split(';')
    const rowCells = row.split(';')

    expect(rowCells[headerCells.indexOf('"Categoria"')]).toBe('"Trade"')
  })

  it('restores version-1 backups by merging entries and deriving stable keys', async () => {
    await service.upsert(item)
    const backup = {
      version: 1,
      exportedAt: new Date().toISOString(),
      items: [
        {
          ...item,
          cardId: 'base1-4',
          name: 'Charizard',
          quantity: 1,
          key: 'tcgdex:base1-4',
          updatedAt: new Date().toISOString(),
        },
      ],
    }

    expect(await service.restoreBackup(backup)).toBe(1)
    expect((await service.list()).map((entry) => entry.name).sort()).toEqual(['Charizard', 'Pikachu'])
  })

  it('rejects a backup with an unsupported version', async () => {
    await expect(service.restoreBackup({ version: 99, items: [] })).rejects.toThrow('nao suportado')
  })

  it('validates and restores pending deletions from a complete backup', async () => {
    const change: CollectionSyncChange = {
      key: 'tcgdex:en:basep-1',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deleted: true,
    }

    expect(service.validateSyncChanges([change])).toEqual([change])
    await service.restoreSyncChanges([change])

    expect(syncChanges.get(change.key)).toEqual(change)
    expect(() => service.validateSyncChanges([{ ...change, item }])).toThrow('nao pode conter')
  })

  it('migrates existing localStorage records before removing the legacy copy', async () => {
    storage.set('pokedex:user-collection:v1', JSON.stringify([{ ...item, key: 'tcgdex:basep-1', updatedAt: new Date().toISOString() }]))

    const migrated = await service.list()

    expect(migrated).toHaveLength(1)
    expect(migrated[0].key).toBe('tcgdex:en:basep-1')
    expect(storage.has('pokedex:user-collection:v1')).toBe(false)
  })
})
