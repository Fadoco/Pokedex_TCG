import { describe, expect, it } from 'vitest'
import type { PriceHistoryEntry } from '../interfaces/price'
import { latestMarketPrice } from './marketPrice'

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
