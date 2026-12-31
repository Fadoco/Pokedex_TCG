import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CatalogCard } from '../interfaces/card'
import { FavoritesService } from './favoritesService'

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

describe('FavoritesService', () => {
  it('adds a card once and removes it by stable key', () => {
    const service = new FavoritesService()
    const favorite = service.add(card)[0]

    expect(service.add(card)).toHaveLength(1)
    expect(service.isFavorite(card)).toBe(true)
    expect(service.remove(favorite.key)).toEqual([])
  })

  it('keeps same-ID cards in different languages distinct', () => {
    const service = new FavoritesService()
    service.add(card)
    service.add({ ...card, language: 'pt', name: 'Alakazam (PT)' })

    expect(service.list()).toHaveLength(2)
  })

  it('toggles a favorite while retaining its stable card key', () => {
    const service = new FavoritesService()

    expect(service.toggle(card)).toHaveLength(1)
    expect(service.isFavorite(card)).toBe(true)
    expect(service.toggle(card)).toEqual([])
    expect(service.isFavorite(card)).toBe(false)
  })
})
