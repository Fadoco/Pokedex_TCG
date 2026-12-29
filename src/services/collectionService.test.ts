import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UserCollectionItem } from '../interfaces/collection'
import { collectionService } from './collectionService'

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
})

const item: Omit<UserCollectionItem, 'key' | 'updatedAt'> = {
  cardId: 'basep-1',
  source: 'tcgdex',
  name: 'Pikachu',
  cardNumber: '1',
  quantity: 2,
  condition: 'Near Mint',
  finish: 'Holo',
}

afterEach(() => storage.clear())

describe('collectionService', () => {
  it('saves and updates a card by stable source and id', () => {
    collectionService.upsert(item)
    collectionService.upsert({ ...item, quantity: 4 })

    expect(collectionService.list()).toHaveLength(1)
    expect(collectionService.list()[0].quantity).toBe(4)
  })

  it('rejects invalid quantities', () => {
    expect(() => collectionService.upsert({ ...item, quantity: 0 })).toThrow('quantidade')
  })

  it('removes an item by key', () => {
    const saved = collectionService.upsert(item)
    collectionService.remove(saved.key)

    expect(collectionService.list()).toEqual([])
  })

  it('exports escaped CSV rows with the expected collection fields', () => {
    collectionService.upsert({ ...item, name: 'Pikachu "promo"' })

    const csv = collectionService.exportCsv()
    expect(csv).toContain('"Nome";"ID";"Fonte"')
    expect(csv).toContain('"Pikachu ""promo"""')
  })

  it('restores a backup by merging entries without deleting existing cards', () => {
    collectionService.upsert(item)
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

    expect(collectionService.restoreBackup(backup)).toBe(1)
    expect(collectionService.list().map((entry) => entry.name).sort()).toEqual(['Charizard', 'Pikachu'])
  })

  it('rejects a backup with an unsupported version', () => {
    expect(() => collectionService.restoreBackup({ version: 99, items: [] })).toThrow('nao suportado')
  })
})
