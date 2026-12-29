import type { CardReference } from '../interfaces/card'
import type { UserCollectionItem } from '../interfaces/collection'
import type { PriceCurrency, PriceHistoryEntry } from '../interfaces/price'
import { priceHistoryService } from './priceHistoryService'

interface PriceHistoryReader {
  getForCard(card: CardReference): Promise<PriceHistoryEntry[]>
}

export interface PortfolioQuote {
  marketSource: string
  currency: PriceCurrency
  estimatedValue: number
  itemCount: number
  totalItems: number
  latestFetchedAt: string
  investedInCoveredItems: number
  coveredInvestmentItems: number
  profitEstimate?: number
  profitPercent?: number
  history: Array<{ date: string; amount: number; itemCount: number }>
  cards: Array<{
    key: string
    cardId: string
    source: UserCollectionItem['source']
    language: string
    name: string
    imageSmall?: string
    amount: number
    quantity: number
    fetchedAt: string
  }>
}

export interface PortfolioFinanceSnapshot {
  quotes: PortfolioQuote[]
  investedByCurrency: Partial<Record<PriceCurrency, number>>
}

function monthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function latestBy<T>(values: T[], keyOf: (value: T) => string, dateOf: (value: T) => string) {
  const latest = new Map<string, T>()
  for (const value of values) {
    const key = keyOf(value)
    const current = latest.get(key)
    if (!current || dateOf(value) > dateOf(current)) latest.set(key, value)
  }
  return latest
}

export class PortfolioFinanceService {
  private readonly history: PriceHistoryReader

  constructor(history: PriceHistoryReader = priceHistoryService) {
    this.history = history
  }

  async summarize(items: UserCollectionItem[]): Promise<PortfolioFinanceSnapshot> {
    const historiesByItem = await Promise.all(items.map(async (item) => ({
      item,
      entries: (await this.history.getForCard({
        source: item.source,
        id: item.cardId,
        language: item.language ?? 'en',
      })).filter((entry) => entry.label === 'Mercado'),
    })))
    const marketKeys = new Set(historiesByItem.flatMap(({ entries }) => entries.map((entry) => `${entry.marketSource}\u0000${entry.currency}`)))
    const investedByCurrency: Partial<Record<PriceCurrency, number>> = {}
    for (const item of items) {
      if (item.purchasePrice !== undefined && item.purchaseCurrency) {
        investedByCurrency[item.purchaseCurrency] = (investedByCurrency[item.purchaseCurrency] ?? 0)
          + item.purchasePrice * item.quantity
      }
    }

    const quotes: PortfolioQuote[] = []
    for (const marketKey of marketKeys) {
      const [marketSource, currency] = marketKey.split('\u0000') as [string, PriceCurrency]
      const quoteRows = historiesByItem.flatMap(({ item, entries }) => {
        const matching = entries.filter((entry) => entry.marketSource === marketSource && entry.currency === currency)
        const byDay = latestBy(matching, (entry) => entry.fetchedAt.slice(0, 10), (entry) => entry.fetchedAt)
        return [...byDay.values()].map((entry) => ({ item, entry }))
      })
      const currentByItem = latestBy(
        quoteRows,
        (row) => `${row.item.source}:${row.item.language ?? 'en'}:${row.item.cardId}`,
        (row) => row.entry.fetchedAt,
      )
      if (currentByItem.size === 0) continue

      let estimatedValue = 0
      let investedInCoveredItems = 0
      let coveredInvestmentItems = 0
      let latestFetchedAt = ''
      const cards = []
      for (const { item, entry } of currentByItem.values()) {
        estimatedValue += entry.amount * item.quantity
        if (entry.fetchedAt > latestFetchedAt) latestFetchedAt = entry.fetchedAt
        cards.push({
          key: item.key,
          cardId: item.cardId,
          source: item.source,
          language: item.language ?? 'en',
          name: item.name,
          imageSmall: item.imageSmall,
          amount: entry.amount,
          quantity: item.quantity,
          fetchedAt: entry.fetchedAt,
        })
        if (item.purchaseCurrency === currency && item.purchasePrice !== undefined) {
          investedInCoveredItems += item.purchasePrice * item.quantity
          coveredInvestmentItems += 1
        }
      }
      const hasCompleteInvestment = coveredInvestmentItems === currentByItem.size && coveredInvestmentItems > 0
      const profitEstimate = hasCompleteInvestment ? estimatedValue - investedInCoveredItems : undefined
      const history = this.buildHistory(historiesByItem, marketSource, currency)
      quotes.push({
        marketSource,
        currency,
        estimatedValue,
        itemCount: currentByItem.size,
        totalItems: items.length,
        latestFetchedAt,
        investedInCoveredItems,
        coveredInvestmentItems,
        profitEstimate,
        profitPercent: hasCompleteInvestment && investedInCoveredItems > 0
          ? ((estimatedValue - investedInCoveredItems) / investedInCoveredItems) * 100
          : undefined,
        history,
        cards: cards.sort((left, right) => right.amount * right.quantity - left.amount * left.quantity),
      })
    }

    return {
      quotes: quotes.sort((left, right) => left.marketSource.localeCompare(right.marketSource) || left.currency.localeCompare(right.currency)),
      investedByCurrency,
    }
  }

  private buildHistory(
    histories: Array<{ item: UserCollectionItem; entries: PriceHistoryEntry[] }>,
    marketSource: string,
    currency: PriceCurrency,
  ) {
    const monthKeys = new Set<string>()
    for (const { entries } of histories) {
      for (const entry of entries) {
        if (entry.marketSource === marketSource && entry.currency === currency) monthKeys.add(monthKey(new Date(entry.fetchedAt)))
      }
    }
    const orderedMonths = [...monthKeys].sort().slice(-12)
    return orderedMonths.map((month) => {
      const monthEnd = new Date(`${month}-01T00:00:00`)
      monthEnd.setMonth(monthEnd.getMonth() + 1)
      monthEnd.setMilliseconds(-1)
      let amount = 0
      let itemCount = 0
      for (const { item, entries } of histories) {
        const point = entries
          .filter((entry) => entry.marketSource === marketSource && entry.currency === currency && entry.fetchedAt <= monthEnd.toISOString())
          .sort((left, right) => right.fetchedAt.localeCompare(left.fetchedAt))[0]
        if (point) {
          amount += point.amount * item.quantity
          itemCount += 1
        }
      }
      return { date: month, amount, itemCount }
    })
  }
}

export const portfolioFinanceService = new PortfolioFinanceService()
