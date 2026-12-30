import { afterEach, describe, expect, it, vi } from 'vitest'
import { deckService, deckSize } from './deckService'
import type { UserCollectionItem } from '../interfaces/collection'

const values = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => values.set(key, value),
})
vi.stubGlobal('crypto', { randomUUID: () => 'deck-id' })

const card: UserCollectionItem = {
  key: 'tcgdex:en:card-1',
  cardId: 'card-1',
  source: 'tcgdex',
  language: 'en',
  name: 'Pikachu',
  cardNumber: '1',
  quantity: 4,
  condition: 'Near Mint',
  finish: 'Normal',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

afterEach(() => values.clear())

describe('deckService', () => {
  it('creates and saves a local deck', () => {
    const deck = deckService.create('Deck de teste')
    const saved = deckService.save({
      ...deck,
      cards: [{ key: card.key, card, quantity: 4 }],
    })

    expect(saved.name).toBe('Deck de teste')
    expect(deckService.list()).toEqual([saved])
  })

  it('does not allow more than 60 cards or duplicate printings', () => {
    const deck = deckService.create('Deck de teste')
    expect(() => deckService.save({
      ...deck,
      cards: [{ key: card.key, card, quantity: deckSize + 1 }],
    })).toThrow('60 cartas')
    expect(() => deckService.save({
      ...deck,
      cards: [
        { key: card.key, card, quantity: 1 },
        { key: card.key, card, quantity: 1 },
      ],
    })).toThrow('mais de uma vez')
  })

  it('rejects corrupted local deck data', () => {
    values.set('carddex:decks:v1', '{')
    expect(() => deckService.list()).toThrow('listas de decks locais')
  })
})
