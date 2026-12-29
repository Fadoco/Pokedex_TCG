import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CatalogCard } from '../../interfaces/card'
import { extractMarketPrices, fetchExchangeRate } from './prices'

const card: CatalogCard = {
  id: 'card-1',
  name: 'Test card',
  localNumber: '1',
  language: 'en',
  types: [],
  source: 'pokemon-tcg',
  subtypes: [],
  nationalPokedexNumbers: [],
  evolvesTo: [],
  abilities: [],
  attacks: [],
  weaknesses: [],
  resistances: [],
  raw: {
    tcgplayer: {
      updatedAt: '2026-12-28T12:00:00Z',
      prices: {
        holofoil: { low: 2, mid: 3, market: 4, high: 5 },
      },
    },
  },
}

afterEach(() => vi.unstubAllGlobals())

describe('market prices', () => {
  it('keeps the USD source quote and its update timestamp', () => {
    const prices = extractMarketPrices(card)
    expect(prices).toEqual([
      { label: 'Minimo', amount: 2, currency: 'USD', updatedAt: '2026-12-28T12:00:00Z', source: 'TCGplayer · holofoil' },
      { label: 'Medio', amount: 3, currency: 'USD', updatedAt: '2026-12-28T12:00:00Z', source: 'TCGplayer · holofoil' },
      { label: 'Mercado', amount: 4, currency: 'USD', updatedAt: '2026-12-28T12:00:00Z', source: 'TCGplayer · holofoil' },
      { label: 'Maximo', amount: 5, currency: 'USD', updatedAt: '2026-12-28T12:00:00Z', source: 'TCGplayer · holofoil' },
    ])
  })

  it('does not make up missing market prices', () => {
    expect(extractMarketPrices({ ...card, raw: {} })).toEqual([])
  })

  it('returns the exchange rate and the provider date', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ date: '2026-12-29', base: 'USD', quote: 'BRL', rate: 5.67 }],
    }))

    await expect(fetchExchangeRate('USD', 'BRL')).resolves.toEqual({
      base: 'USD',
      quote: 'BRL',
      rate: 5.67,
      date: '2026-12-29',
    })
  })
})
