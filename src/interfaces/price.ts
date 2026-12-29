export type PriceCurrency = 'USD' | 'EUR' | 'BRL'

export interface MarketPrice {
  label: string
  amount: number
  currency: PriceCurrency
  updatedAt?: string
  source: string
}

export interface ExchangeRate {
  base: PriceCurrency
  quote: PriceCurrency
  rate: number
  date: string
}

export interface PriceHistoryEntry {
  marketSource: string
  label: string
  amount: number
  currency: PriceCurrency
  observedAt?: string
  fetchedAt: string
}
