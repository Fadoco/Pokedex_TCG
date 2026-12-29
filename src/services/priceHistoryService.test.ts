import { describe, expect, it, vi } from 'vitest'
import type { CatalogCard } from '../interfaces/card'
import type { PriceHistoryEntry } from '../interfaces/price'
import { PriceHistoryService } from './priceHistoryService'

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
  raw: {
    pricing: {
      tcgplayer: { unit: 'USD', updated: '2026-12-28', marketPrice: 12.5 },
    },
  },
}

describe('PriceHistoryService', () => {
  it('records source quotes without converting them into market prices', async () => {
    const savePriceHistory = vi.fn<(card: CatalogCard, entries: PriceHistoryEntry[]) => Promise<void>>().mockResolvedValue(undefined)
    const service = new PriceHistoryService({
      savePriceHistory,
      getPriceHistory: vi.fn().mockResolvedValue([]),
    })

    await service.recordCard(card)

    expect(savePriceHistory).toHaveBeenCalledOnce()
    expect(savePriceHistory.mock.calls[0][1]).toMatchObject([
      { marketSource: 'TCGplayer', label: 'Mercado', amount: 12.5, currency: 'USD', observedAt: '2026-12-28' },
    ])
  })

  it('does not create history entries when the source has no prices', async () => {
    const savePriceHistory = vi.fn().mockResolvedValue(undefined)
    const service = new PriceHistoryService({
      savePriceHistory,
      getPriceHistory: vi.fn().mockResolvedValue([]),
    })

    await service.recordCard({ ...card, raw: {} })

    expect(savePriceHistory).not.toHaveBeenCalled()
  })
})
