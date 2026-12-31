import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CollectionSyncChange, UserCollectionItem } from '../interfaces/collection'
import type { CollectionHistoryEntry } from '../interfaces/collection'
import { CollectionService } from './collectionService'

const storage = new Map<string, string>()
const items = new Map<string, UserCollectionItem>()
const syncChanges = new Map<string, CollectionSyncChange>()
const history = new Map<string, CollectionHistoryEntry>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
})

const collectionStorage = {
  async listCollectionItems() {
    return [...items.values()]
  },
  async getCollectionItem(key: string) {
    return items.get(key)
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
  async addCollectionHistoryEntries(entries: CollectionHistoryEntry[]) {
    entries.forEach((entry) => history.set(entry.id, entry))
  },
  async listCollectionHistory(itemKey: string, limit = 100) {
    return [...history.values()]
      .filter((entry) => entry.itemKey === itemKey)
      .sort((left, right) => right.changedAt.localeCompare(left.changedAt))
      .slice(0, limit)
  },
  async listAllCollectionHistory() {
    return [...history.values()]
  },
  async markCollectionHistorySynced(itemKey: string) {
    for (const [id, entry] of history) {
      if (entry.itemKey === itemKey && (entry.syncState === 'local' || entry.syncState === 'pending')) {
        history.set(id, { ...entry, syncState: 'synced' })
      }
    }
  },
}

const item: Omit<UserCollectionItem, 'key' | 'updatedAt'> = {
  cardId: 'basep-1',
  source: 'tcgdex',
  language: 'en',
  name: 'Pikachu',
  cardNumber: '1',
  types: ['Lightning'],
  quantity: 2,
  condition: 'Near Mint',
  finish: 'Holo',
}

let service: CollectionService

beforeEach(() => {
  storage.clear()
  items.clear()
  syncChanges.clear()
  history.clear()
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
      rarities: [],
      categories: [],
      types: ['Lightning'],
      setNames: [],
      finishes: ['Holo'],
    })
  })

  it('finds the same catalog card across translated names and set titles', async () => {
    await service.upsert({
      ...item,
      cardId: 'set-001',
      language: 'en',
      name: 'Pikachu',
      setName: 'Base Set',
      cardNumber: '1',
    })
    await service.upsert({
      ...item,
      cardId: 'set-001',
      language: 'pt',
      name: 'Pikachu',
      setName: 'Conjunto Base',
      cardNumber: '1',
    })

    const groups = await service.findPotentialDuplicates()

    expect(groups).toHaveLength(1)
    expect(groups[0].map((entry) => entry.language)).toEqual(['en', 'pt'])
  })

  it('filters duplicates by printing attributes and applies batch changes without losing card details', async () => {
    const owned = await service.upsert({
      ...item,
      quantity: 3,
      setName: 'Base Set',
      rarity: 'Rare',
      types: ['Lightning'],
      notes: 'Keep this note',
      storageLocation: 'Binder 1',
    })
    await service.upsert({
      ...item,
      cardId: 'card-2',
      quantity: 1,
      setName: 'Jungle',
      rarity: 'Common',
      finish: 'Normal',
    })

    const matches = await service.search({
      rarity: 'Rare',
      type: 'Lightning',
      setName: 'Base Set',
      finish: 'Holo',
      duplicatesOnly: true,
      pageSize: 10,
    })
    expect(matches.items.map((entry) => entry.key)).toEqual([owned.key])

    const updated = await service.updateMany([owned.key], {
      condition: 'Lightly Played',
      category: 'Trade binder',
      storageLocation: undefined,
    })
    expect(updated[0]).toMatchObject({
      quantity: 3,
      finish: 'Holo',
      rarity: 'Rare',
      types: ['Lightning'],
      notes: 'Keep this note',
      condition: 'Lightly Played',
      category: 'Trade binder',
      storageLocation: undefined,
    })
    expect(syncChanges.get(owned.key)?.item).toEqual(updated[0])
  })

  it('filters cards without a recorded purchase price', async () => {
    const priced = await service.upsert({ ...item, cardId: 'priced', purchasePrice: 10 })
    await service.upsert({ ...item, cardId: 'unpriced', purchasePrice: undefined })

    const results = await service.search({ purchasePriceMissing: true, pageSize: 10 })

    expect(results.items.map((entry) => entry.key)).toEqual(['tcgdex:en:unpriced'])
    expect(results.items).not.toContainEqual(expect.objectContaining({ key: priced.key }))
  })

  it('filters and summarizes collection folders without changing card records', async () => {
    const tradeCard = await service.upsert({ ...item, cardId: 'trade-card', category: 'Trocas' })
    await service.upsert({ ...item, cardId: 'binder-card', category: 'Álbum principal' })

    const results = await service.search({ category: 'Trocas', pageSize: 10 })

    expect(results.items.map((entry) => entry.key)).toEqual([tradeCard.key])
    expect((await service.getSummary()).categories).toEqual(['Álbum principal', 'Trocas'])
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

  it('records add, update, removal, origin and successful sync state locally', async () => {
    const saved = await service.upsert(item)
    await service.upsert({ ...item, quantity: 3 })
    await service.markHistorySynced(saved.key)
    await service.remove(saved.key)

    const entries = await service.listHistory(saved.key)
    expect(entries.map((entry) => entry.action)).toEqual(['removed', 'updated', 'added'])
    expect(entries[0].syncState).toBe('local')
    expect(entries[1].syncState).toBe('synced')
    expect(entries[2].syncState).toBe('synced')
    expect(entries[0].snapshot.quantity).toBe(3)

    await service.applyRemoteItem({ ...saved, key: 'tcgdex:en:remote-card', cardId: 'remote-card' })
    expect((await service.listHistory('tcgdex:en:remote-card'))[0]).toMatchObject({
      action: 'added',
      origin: 'other-device',
      syncState: 'received',
    })
  })

  it('suggests cross-language duplicate candidates without merging printing details', async () => {
    await service.upsert({
      ...item,
      name: 'Pikachu',
      cardId: 'pika-en',
      language: 'en',
      setName: 'Base Set',
      cardNumber: '025',
      finish: 'Holo',
    })
    await service.upsert({
      ...item,
      name: 'Pikachu',
      cardId: 'pika-pt',
      language: 'pt',
      setName: 'Base Set',
      cardNumber: '025',
      finish: 'Normal',
    })
    await service.upsert({ ...item, cardId: 'unknown-printing', setName: undefined })

    const groups = await service.findPotentialDuplicates()

    expect(groups).toHaveLength(1)
    expect(groups[0].map((entry) => [entry.language, entry.finish])).toEqual([
      ['en', 'Holo'],
      ['pt', 'Normal'],
    ])
  })

  it('creates a safe inventory report without estimated or purchase prices', async () => {
    await service.upsert({
      ...item,
      name: '<img src=x onerror=alert(1)>',
      setName: 'Set & Promo',
      imageSmall: 'javascript:alert(1)',
      purchasePrice: 999,
      notes: 'Private note',
    })

    const report = await service.createInsuranceReport()

    expect(report).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(report).toContain('Set &amp; Promo')
    expect(report).not.toContain('javascript:')
    expect(report).not.toContain('999')
    expect(report).not.toContain('Private note')
    expect(report).toContain('não representa avaliação nem preço de mercado')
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

  it('imports exported CSV without replacing existing cards and queues new cards for sync', async () => {
    const csv = [
      '"Nome";"ID";"Fonte";"Idioma";"Colecao";"Numero";"Raridade";"Quantidade";"Conservacao";"Acabamento";"Categoria";"Data de aquisicao";"Valor pago";"Moeda";"Local";"Observacoes"',
      '"Pikachu";"basep-1";"tcgdex";"en";"Base";"1";"Rare";"2";"Near Mint";"Holo";"Trocas";"2026-06-01";"12,50";"BRL";"Pasta 1";"Linha 1; ""promo"";\ncom separador"',
    ].join('\r\n')

    const firstImport = await service.importCsv(`\uFEFF${csv}`)
    expect(firstImport).toEqual({ added: 1, skippedExisting: 0 })
    const saved = (await service.list())[0]
    expect(saved).toMatchObject({
      cardId: 'basep-1',
      category: 'Trocas',
      quantity: 2,
      purchasePrice: 12.5,
      purchaseCurrency: 'BRL',
      storageLocation: 'Pasta 1',
      notes: 'Linha 1; "promo";\ncom separador',
    })
    expect(syncChanges.get(saved.key)?.item).toEqual(saved)

    await service.upsert({ ...item, cardId: 'existing', name: 'Minha carta' })
    const duplicateCsv = csv.replace('"basep-1"', '"existing"').replace('"Pikachu"', '"Outro nome"')
    expect(await service.importCsv(duplicateCsv)).toEqual({ added: 0, skippedExisting: 1 })
    expect((await service.list()).find((entry) => entry.cardId === 'existing')?.name).toBe('Minha carta')
  })

  it('validates every CSV row before writing any imported card', async () => {
    const csv = [
      '"Nome";"ID";"Fonte";"Idioma";"Colecao";"Numero";"Raridade";"Quantidade";"Conservacao";"Acabamento"',
      '"Pikachu";"basep-1";"tcgdex";"en";"Base";"1";"Rare";"1";"Near Mint";"Normal"',
      '"Invalid";"bad";"unknown";"en";"Base";"2";"Rare";"1";"Near Mint";"Normal"',
    ].join('\r\n')

    await expect(service.importCsv(csv)).rejects.toThrow('linha 3')
    expect(await service.list()).toEqual([])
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
