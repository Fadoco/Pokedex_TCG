import type { PriceHistoryEntry } from '../interfaces/price'

export function latestMarketPrice(entries: readonly PriceHistoryEntry[]): PriceHistoryEntry | undefined {
  let latest: PriceHistoryEntry | undefined
  for (const entry of entries) {
    if (entry.label !== 'Mercado') continue
    if (!latest || entry.fetchedAt > latest.fetchedAt) latest = entry
  }
  return latest
}
