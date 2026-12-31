import { describe, expect, it } from 'vitest'
import type { PriceHistoryEntry } from '../interfaces/price'
import type { UserCollectionItem } from '../interfaces/collection'
import { PortfolioFinanceService } from './portfolioFinanceService'

const items: UserCollectionItem[] = [
  {
    key: 'tcgdex:en:one',
    source: 'tcgdex',
    cardId: 'one',
    language: 'en',
    name: 'One',
    cardNumber: '1',
    quantity: 2,
    condition: 'Near Mint',
    finish: 'Holo',
    purchasePrice: 4,
    purchaseCurrency: 'USD',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    key: 'tcgdex:en:two',
    source: 'tcgdex',
    cardId: 'two',
    language: 'en',
    name: 'Two',
    cardNumber: '2',
    quantity: 1,
    condition: 'Near Mint',
    finish: 'Normal',
    purchasePrice: 10,
    purchaseCurrency: 'BRL',
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
]

const history: PriceHistoryEntry[] = [
  { marketSource: 'TCGplayer', label: 'Mercado', amount: 5, currency: 'USD', fetchedAt: '2026-01-01T00:00:00.000Z' },
  { marketSource: 'TCGplayer', label: 'Mercado', amount: 7, currency: 'USD', fetchedAt: '2026-02-01T00:00:00.000Z' },
  { marketSource: 'Cardmarket', label: 'Mercado', amount: 12, currency: 'EUR', fetchedAt: '2026-02-01T00:00:00.000Z' },
]

describe('PortfolioFinanceService', () => {
  it('keeps market and currency totals separate and multiplies by quantity', async () => {
    const service = new PortfolioFinanceService({
      async getForCard(card) {
        return card.id === 'one' ? history : []
      },
    })

    const result = await service.summarize(items)

    expect(result.quotes).toEqual([
      expect.objectContaining({ marketSource: 'Cardmarket', currency: 'EUR', estimatedValue: 24, itemCount: 1 }),
      expect.objectContaining({ marketSource: 'TCGplayer', currency: 'USD', estimatedValue: 14, itemCount: 1 }),
    ])
    expect(result.investedByCurrency).toEqual({ USD: 8, BRL: 10 })
    expect(result.quotes.find((quote) => quote.currency === 'USD')?.profitEstimate).toBe(6)
  })

  it('does not report profit when purchase and market currencies do not match or are incomplete', async () => {
    const service = new PortfolioFinanceService({
      async getForCard() {
        return [history[0]]
      },
    })
    const result = await service.summarize(items)

    expect(result.quotes[0].profitEstimate).toBeUndefined()
    expect(result.quotes[0].profitPercent).toBeUndefined()
  })

  it('keeps a market estimate when no purchase price was entered', async () => {
    const itemWithoutPurchasePrice: UserCollectionItem = {
      ...items[0],
      purchasePrice: undefined,
      purchaseCurrency: undefined,
    }
    const service = new PortfolioFinanceService({
      async getForCard(card) {
        return card.id === itemWithoutPurchasePrice.cardId ? history : []
      },
    })

    const result = await service.summarize([itemWithoutPurchasePrice])
    const marketQuote = result.quotes.find((quote) => quote.marketSource === 'TCGplayer')

    expect(marketQuote).toMatchObject({
      currency: 'USD',
      estimatedValue: 14,
      investedInCoveredItems: 0,
      coveredInvestmentItems: 0,
    })
    expect(marketQuote?.profitEstimate).toBeUndefined()
    expect(result.investedByCurrency).toEqual({})
  })
})
