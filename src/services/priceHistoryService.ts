import type { CardReference, CatalogCard } from '../interfaces/card'
import type { PriceHistoryEntry } from '../interfaces/price'
import { databaseService } from '../database/databaseService'
import { extractMarketPrices } from './api/prices'

interface PriceHistoryStorage {
  savePriceHistory(card: CatalogCard, entries: PriceHistoryEntry[]): Promise<void>
  getPriceHistory(card: CardReference): Promise<PriceHistoryEntry[]>
}

export class PriceHistoryService {
  private readonly storage: PriceHistoryStorage

  constructor(storage: PriceHistoryStorage = databaseService) {
    this.storage = storage
  }

  async recordCard(card: CatalogCard) {
    const prices = extractMarketPrices(card)
    if (prices.length === 0) return

    const fetchedAt = new Date().toISOString()
    await this.storage.savePriceHistory(card, prices.map((price) => ({
      marketSource: price.source,
      label: price.label,
      amount: price.amount,
      currency: price.currency,
      observedAt: price.updatedAt,
      fetchedAt,
    })))
  }

  getForCard(card: CardReference) {
    return this.storage.getPriceHistory(card)
  }
}

export const priceHistoryService = new PriceHistoryService()
