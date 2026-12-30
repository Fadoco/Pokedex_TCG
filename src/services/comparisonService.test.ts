import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CatalogCard } from '../interfaces/card'
import { comparisonService } from './comparisonService'

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
})

function card(id: string): CatalogCard {
  return {
    id,
    name: `Card ${id}`,
    localNumber: id,
    language: 'en',
    types: [],
    source: 'tcgdex',
    subtypes: [],
    nationalPokedexNumbers: [],
    evolvesTo: [],
    abilities: [],
    attacks: [{ name: 'Attack', cost: ['Fire'], damage: '20' }],
    weaknesses: [],
    resistances: [],
    raw: {},
  }
}

afterEach(() => storage.clear())

describe('comparisonService', () => {
  it('adds unique comparison cards with their combat data', () => {
    comparisonService.add(card('1'))
    comparisonService.add(card('1'))

    expect(comparisonService.list()).toHaveLength(1)
    expect(comparisonService.list()[0].attacks[0].damage).toBe('20')
  })

  it('limits the comparison to three cards', () => {
    comparisonService.add(card('1'))
    comparisonService.add(card('2'))
    comparisonService.add(card('3'))

    expect(() => comparisonService.add(card('4'))).toThrow('ate 3 cartas')
  })

  it('adds two language printings as one comparison update', () => {
    const portuguese = { ...card('same'), language: 'pt', name: 'Carta' }
    const english = { ...card('same'), language: 'en', name: 'Card' }

    expect(comparisonService.addMany([portuguese, english])).toHaveLength(2)
    expect(comparisonService.list().map((entry) => entry.language)).toEqual(['pt', 'en'])
  })

  it('does not partially add printings when the comparison is full', () => {
    comparisonService.add(card('1'))
    comparisonService.add(card('2'))
    comparisonService.add(card('3'))

    expect(() => comparisonService.addMany([
      { ...card('4'), language: 'pt' },
      { ...card('5'), language: 'fr' },
    ])).toThrow('ate 3 cartas')
    expect(comparisonService.list()).toHaveLength(3)
  })
})
