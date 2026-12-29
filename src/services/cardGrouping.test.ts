import { describe, expect, it } from 'vitest'
import type { CatalogCard } from '../interfaces/card'
import { groupLocalizedPrintings } from './cardGrouping'

function card(id: string, language: string, name: string, source: CatalogCard['source'] = 'tcgdex'): CatalogCard {
  return {
    id,
    language,
    name,
    source,
    localNumber: '25',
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
}

describe('groupLocalizedPrintings', () => {
  it('groups only exact source IDs and keeps every locale printing', () => {
    const groups = groupLocalizedPrintings([
      card('base1-25', 'pt', 'Pikachu'),
      card('base1-25', 'en', 'Pikachu'),
      card('base1-26', 'en', 'Pikachu'),
      card('base1-25', 'fr', 'Pikachu', 'pokemon-tcg'),
    ])

    expect(groups).toHaveLength(3)
    expect(groups.find((group) => group.key === 'tcgdex:base1-25')?.printings.map((item) => item.language)).toEqual(['en', 'pt'])
    expect(groups.find((group) => group.key === 'tcgdex:base1-25')?.primary.language).toBe('en')
  })

  it('does not duplicate a locale printing with the same stable identity', () => {
    const groups = groupLocalizedPrintings([
      card('base1-25', 'en', 'Pikachu'),
      card('base1-25', 'en', 'Pikachu (duplicate)'),
    ])

    expect(groups).toHaveLength(1)
    expect(groups[0].printings).toHaveLength(1)
  })
})
