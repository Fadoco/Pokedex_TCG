import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UserCollectionItem } from '../interfaces/collection'
import { createTradeCards, TradeListService } from './tradeListService'

const records = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => records.get(key) ?? null,
  setItem: (key: string, value: string) => records.set(key, value),
  removeItem: (key: string) => records.delete(key),
})

const item: UserCollectionItem = {
  key: 'tcgdex:en:card-1',
  cardId: 'card-1',
  source: 'tcgdex',
  language: 'en',
  name: 'Pikachu',
  setName: 'Base',
  cardNumber: '1/10',
  quantity: 3,
  condition: 'Near Mint',
  finish: 'Normal',
  purchasePrice: 15,
  purchaseCurrency: 'BRL',
  notes: 'Privada',
  storageLocation: 'Pasta 1',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

afterEach(() => records.clear())

describe('TradeListService', () => {
  it('only shares marked extra copies and excludes private possession details', () => {
    const cards = createTradeCards([item, { ...item, key: 'tcgdex:en:card-2', quantity: 1 }], {
      [item.key]: 5,
      'tcgdex:en:card-2': 1,
    })

    expect(cards).toEqual([{
      id: 'card-1',
      source: 'tcgdex',
      language: 'en',
      name: 'Pikachu',
      imageSmall: undefined,
      setName: 'Base',
      cardNumber: '1/10',
      rarity: undefined,
      quantity: 2,
    }])
    expect(JSON.stringify(cards)).not.toContain('Privada')
    expect(JSON.stringify(cards)).not.toContain('purchasePrice')
  })

  it('rejects marking more copies than are owned beyond the first copy', () => {
    const service = new TradeListService()
    expect(() => service.setQuantity(item.key, 3, item.quantity - 1)).toThrow('cópias extras')
  })

  it('persists and clears the selected trade quantity', () => {
    const service = new TradeListService()
    service.setQuantity(item.key, 2, item.quantity - 1)

    expect(service.list()).toEqual({ [item.key]: 2 })
    expect(service.setQuantity(item.key, 0, item.quantity - 1)).toEqual({})
  })

  it('removes stale trade selections after a collection card is deleted', () => {
    const service = new TradeListService()
    service.setQuantity(item.key, 1, item.quantity - 1)

    expect(service.remove(item.key)).toEqual({})
  })
})
