import type { CatalogCard } from '../../interfaces/card'
import type { ExchangeRate, MarketPrice, PriceCurrency } from '../../interfaces/price'

interface NumericPriceFields {
  low?: number | null
  avg?: number | null
  average?: number | null
  mid?: number | null
  trend?: number | null
  market?: number | null
  marketPrice?: number | null
  lowPrice?: number | null
  midPrice?: number | null
  high?: number | null
  highPrice?: number | null
  updated?: string
  updatedAt?: string
  unit?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function addPrice(
  output: MarketPrice[],
  label: string,
  amount: unknown,
  currency: PriceCurrency,
  updatedAt: string | undefined,
  source: string,
) {
  if (validPrice(amount)) output.push({ label, amount, currency, updatedAt, source })
}

function addSourcePrices(
  output: MarketPrice[],
  value: unknown,
  currency: PriceCurrency,
  source: string,
  fallbackUpdatedAt?: string,
) {
  if (!isRecord(value)) return
  const fields = value as NumericPriceFields
  const updatedAt = fields.updatedAt ?? fields.updated ?? fallbackUpdatedAt
  const unit = fields.unit?.toUpperCase()
  const resolvedCurrency = unit === 'USD' || unit === 'EUR' || unit === 'BRL' ? unit : currency
  addPrice(output, 'Minimo', fields.low ?? fields.lowPrice, resolvedCurrency, updatedAt, source)
  addPrice(output, 'Medio', fields.avg ?? fields.average ?? fields.mid ?? fields.midPrice, resolvedCurrency, updatedAt, source)
  addPrice(output, 'Mercado', fields.market ?? fields.marketPrice ?? fields.trend, resolvedCurrency, updatedAt, source)
  addPrice(output, 'Maximo', fields.high ?? fields.highPrice, resolvedCurrency, updatedAt, source)
}

export function extractMarketPrices(card: CatalogCard): MarketPrice[] {
  if (!isRecord(card.raw)) return []

  const result: MarketPrice[] = []
  const raw = card.raw
  if (isRecord(raw.pricing)) {
    const pricing = raw.pricing
    addSourcePrices(result, pricing.tcgplayer, 'USD', 'TCGplayer')
    addSourcePrices(result, pricing.cardmarket, 'EUR', 'Cardmarket')
  }

  if (isRecord(raw.tcgplayer)) {
    const tcgplayer = raw.tcgplayer
    const updatedAt = typeof tcgplayer.updatedAt === 'string' ? tcgplayer.updatedAt : undefined
    const pricesByVariant = isRecord(tcgplayer.prices) ? tcgplayer.prices : {}
    for (const [variant, prices] of Object.entries(pricesByVariant)) {
      addSourcePrices(result, prices, 'USD', `TCGplayer · ${variant}`, updatedAt)
    }
    if (Object.keys(pricesByVariant).length === 0) {
      addSourcePrices(result, tcgplayer, 'USD', 'TCGplayer')
    }
  }

  if (isRecord(raw.cardmarket)) {
    const cardmarket = raw.cardmarket
    const updatedAt = typeof cardmarket.updatedAt === 'string' ? cardmarket.updatedAt : undefined
    const prices = isRecord(cardmarket.prices) ? cardmarket.prices : cardmarket
    addPrice(result, 'Minimo', prices.lowPrice, 'EUR', updatedAt, 'Cardmarket')
    addPrice(result, 'Medio', prices.averageSellPrice, 'EUR', updatedAt, 'Cardmarket')
    addPrice(result, 'Mercado', prices.trendPrice, 'EUR', updatedAt, 'Cardmarket')
    addPrice(result, 'Maximo', prices.highPrice, 'EUR', updatedAt, 'Cardmarket')
  }

  return result
}

interface FrankfurterRate {
  date: string
  base: string
  quote: string
  rate: number
}

export async function fetchExchangeRate(base: PriceCurrency, quote: PriceCurrency): Promise<ExchangeRate> {
  if (base === quote) {
    return { base, quote, rate: 1, date: new Date().toISOString().slice(0, 10) }
  }

  const params = new URLSearchParams({ base, quotes: quote })
  const response = await fetch(`https://api.frankfurter.dev/v2/rates?${params}`)
  if (!response.ok) throw new Error(`Servico cambial respondeu com status ${response.status}`)

  const rates = await response.json() as FrankfurterRate[]
  const match = rates.find((entry) => entry.base === base && entry.quote === quote)
  if (!match || !validPrice(match.rate)) {
    throw new Error(`Taxa de conversao ${base}/${quote} indisponivel`)
  }
  return { base, quote, rate: match.rate, date: match.date }
}

export function formatMoney(amount: number, currency: PriceCurrency): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(amount)
}
