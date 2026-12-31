import { describe, expect, it } from 'vitest'
import type { PriceHistoryEntry } from '../interfaces/price'
import { formatMarketPriceDate, isMarketPriceStale, latestMarketPrice } from './marketPrice'

describe('latestMarketPrice', () => {
  it('returns the newest market quote and ignores other price labels', () => {
    const older: PriceHistoryEntry = {
      marketSource: 'Cardmarket',
      label: 'Mercado',
      amount: 10,
      currency: 'EUR',
      fetchedAt: '2026-01-01T00:00:00.000Z',
    }
    const newest: PriceHistoryEntry = {
      ...older,
      amount: 12,
      fetchedAt: '2026-01-02T00:00:00.000Z',
    }
    const entries = [older, { ...newest, label: 'Mínimo', amount: 1 }, newest]

    expect(latestMarketPrice(entries)).toBe(newest)
  })

  it('returns no quote when the source has no market price', () => {
    expect(latestMarketPrice([])).toBeUndefined()
  })
})

describe('market price freshness', () => {
  it('marks source quotes older than 30 days as stale', () => {
    const quote: PriceHistoryEntry = {
      marketSource: 'TCGplayer',
      label: 'Mercado',
      amount: 12,
      currency: 'USD',
      observedAt: '2026-04-30',
      fetchedAt: '2026-05-01T12:00:00.000Z',
    }
    const now = new Date(2026, 5, 1).getTime()

    expect(isMarketPriceStale(quote, now)).toBe(true)
    expect(isMarketPriceStale({ ...quote, observedAt: '2026-05-20' }, now)).toBe(false)
  })

  it('uses the local fetch date when a source date is unavailable', () => {
    const quote: PriceHistoryEntry = {
      marketSource: 'TCGplayer',
      label: 'Mercado',
      amount: 12,
      currency: 'USD',
      fetchedAt: '2026-05-20T12:00:00.000Z',
    }

    expect(isMarketPriceStale(quote, new Date(2026, 5, 1).getTime())).toBe(false)
    expect(formatMarketPriceDate('2026-05-20')).toBeTruthy()
    expect(formatMarketPriceDate('not-a-date')).toBeUndefined()
  })
})
