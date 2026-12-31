import { describe, expect, it } from 'vitest'
import type { UserCollectionItem } from '../interfaces/collection'
import { summarizeProfileCollection } from './profileCollection'

function collectionItem(id: string, updatedAt: string, quantity = 1): UserCollectionItem {
  return {
    key: `tcgdex:en:${id}`,
    cardId: id,
    source: 'tcgdex',
    name: id,
    cardNumber: id,
    quantity,
    condition: 'Near Mint',
    finish: 'Normal',
    updatedAt,
  }
}

describe('summarizeProfileCollection', () => {
  it('counts copies and shows the four most recently updated cards without mutating the collection', () => {
    const items = [
      collectionItem('oldest', '2026-01-01T00:00:00.000Z', 2),
      collectionItem('second', '2026-01-02T00:00:00.000Z'),
      collectionItem('third', '2026-01-03T00:00:00.000Z'),
      collectionItem('fourth', '2026-01-04T00:00:00.000Z'),
      collectionItem('newest', '2026-01-05T00:00:00.000Z'),
    ]

    const result = summarizeProfileCollection(items)

    expect(result.totalQuantity).toBe(6)
    expect(result.uniqueCards).toBe(5)
    expect(result.recentCards.map((item) => item.cardId)).toEqual(['newest', 'fourth', 'third', 'second'])
    expect(items.map((item) => item.cardId)).toEqual(['oldest', 'second', 'third', 'fourth', 'newest'])
  })
})
