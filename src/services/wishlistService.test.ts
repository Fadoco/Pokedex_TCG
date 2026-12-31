import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CatalogCard } from '../interfaces/card'
import { filterWishlistNotInCollection, WishlistService } from './wishlistService'

const records = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => records.get(key) ?? null,
  setItem: (key: string, value: string) => records.set(key, value),
  removeItem: (key: string) => records.delete(key),
})

const card: CatalogCard = {
  id: 'base1-1',
  name: 'Alakazam',
  localNumber: '1',
  language: 'en',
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

afterEach(() => records.clear())

describe('WishlistService', () => {
  it('adds a card once and removes it by its language-specific key', () => {
    const service = new WishlistService()
    const entry = service.add(card)[0]

    expect(service.add(card)).toHaveLength(1)
    expect(service.isWishlisted(card)).toBe(true)
    expect(service.remove(entry.key)).toEqual([])
  })

  it('keeps different language printings separate', () => {
    const service = new WishlistService()
    service.add(card)
    service.add({ ...card, language: 'pt', name: 'Alakazam (PT)' })

    expect(service.list()).toHaveLength(2)
  })

  it('adds a checklist batch without duplicating already saved entries', () => {
    const service = new WishlistService()

    expect(service.addMany([card, card])).toHaveLength(1)
    expect(service.addMany([card, { ...card, id: 'base1-2' }])).toHaveLength(2)
  })

  it('only exposes desired cards that are not already in the collection', () => {
    const service = new WishlistService()
    const entry = service.add(card)[0]

    expect(filterWishlistNotInCollection(service.list(), new Set([entry.key]))).toEqual([])
    expect(filterWishlistNotInCollection(service.list(), new Set())).toEqual([entry])
  })
})
