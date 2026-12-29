import { describe, expect, it } from 'vitest'
import type { CatalogCard } from '../interfaces/card'
import { hasCatalogCardChanged, toIndexedCard } from './catalogCardPersistence'

const card: CatalogCard = {
  id: 'base1-1',
  name: 'Alakazam',
  originalName: 'Alakazam',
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
  raw: { id: 'base1-1', name: 'Alakazam' },
}

describe('catalog card persistence', () => {
  it('recognizes identical records so repeated syncs can avoid database writes', () => {
    const stored = toIndexedCard(card)

    expect(hasCatalogCardChanged(stored, toIndexedCard(card))).toBe(false)
  })

  it('detects changes in source fields and raw payload', () => {
    const stored = toIndexedCard(card)

    expect(hasCatalogCardChanged(stored, toIndexedCard({ ...card, imageSmall: 'https://cards.test/image.webp' }))).toBe(true)
    expect(hasCatalogCardChanged(stored, toIndexedCard({
      ...card,
      raw: { id: 'base1-1', name: 'Alakazam updated' },
    }))).toBe(true)
  })
})
