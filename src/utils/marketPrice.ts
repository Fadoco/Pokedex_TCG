import type { PriceHistoryEntry } from '../interfaces/price'

const staleMarketPriceAfterMs = 30 * 24 * 60 * 60 * 1000

export function latestMarketPrice(entries: readonly PriceHistoryEntry[]): PriceHistoryEntry | undefined {
  let latest: PriceHistoryEntry | undefined
  for (const entry of entries) {
    if (entry.label !== 'Mercado') continue
    if (!latest || entry.fetchedAt > latest.fetchedAt) latest = entry
  }
  return latest
}

function parseMarketPriceDate(value: string | undefined): Date | undefined {
  if (!value) return undefined
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (dateOnly) {
    const [, year, month, day] = dateOnly
    const date = new Date(Number(year), Number(month) - 1, Number(day))
    if (date.getFullYear() !== Number(year)
      || date.getMonth() !== Number(month) - 1
      || date.getDate() !== Number(day)) return undefined
    return date
  }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date
}

export function formatMarketPriceDate(value: string | undefined): string | undefined {
  const date = parseMarketPriceDate(value)
  return date ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(date) : undefined
}

export function isMarketPriceStale(entry: PriceHistoryEntry, now = Date.now()): boolean {
  const date = parseMarketPriceDate(entry.observedAt) ?? parseMarketPriceDate(entry.fetchedAt)
  return !date || now - date.getTime() > staleMarketPriceAfterMs
}
