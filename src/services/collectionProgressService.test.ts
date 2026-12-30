import { describe, expect, it } from 'vitest'
import type { CatalogSetSummary } from '../interfaces/card'
import type { UserCollectionItem } from '../interfaces/collection'
import {
  buildCollectionSetProgress,
  calculateExpansionPace,
  getUpcomingExpansionGoalReminders,
} from './collectionProgressService'

const sets: CatalogSetSummary[] = [
  { source: 'tcgdex', setId: 'set-en', setName: 'Base', language: 'en', totalCards: 4 },
  { source: 'tcgdex', setId: 'set-pt', setName: 'Base', language: 'pt', totalCards: 3 },
]

const collection: UserCollectionItem[] = [{
  key: 'tcgdex:en:card-1',
  cardId: 'card-1',
  source: 'tcgdex',
  language: 'en',
  name: 'Carta',
  setName: 'Base',
  cardNumber: '1',
  quantity: 4,
  condition: 'Near Mint',
  finish: 'Normal',
  updatedAt: '2026-01-01T00:00:00.000Z',
}]

describe('buildCollectionSetProgress', () => {
  it('counts unique owned cards by expansion and language, not copies', () => {
    expect(buildCollectionSetProgress(sets, collection)).toEqual([
      {
        source: 'tcgdex',
        language: 'pt',
        setName: 'Base',
        totalCards: 3,
        ownedCards: 0,
        missingCards: 3,
        percentage: 0,
      },
      {
        source: 'tcgdex',
        language: 'en',
        setName: 'Base',
        totalCards: 4,
        ownedCards: 1,
        missingCards: 3,
        percentage: 25,
      },
    ])
  })

  describe('calculateExpansionPace', () => {
    it('calculates weekly acquisition pace from missing cards and deadline', () => {
      expect(calculateExpansionPace(14, '2026-01-08', new Date(2026, 0, 1))).toEqual({
        daysRemaining: 7,
        cardsPerWeek: 14,
      })
    })

    it('reports an expired deadline without inventing a weekly pace', () => {
      expect(calculateExpansionPace(2, '2025-12-31', new Date(2026, 0, 1))).toEqual({
        daysRemaining: 0,
        cardsPerWeek: null,
      })
    })

    it('rejects an impossible deadline', () => {
      expect(() => calculateExpansionPace(2, '2026-02-30')).toThrow('data da meta')
    })
  })

  it('does not report progress for expansions absent from the downloaded catalog', () => {
    expect(buildCollectionSetProgress([], collection)).toEqual([])
  })

  it('reminds about incomplete goals due within seven days and ignores completed or distant goals', () => {
    const progress = buildCollectionSetProgress(sets, collection)
    const reminders = getUpcomingExpansionGoalReminders(progress, [
      { source: 'tcgdex', language: 'en', setName: 'Base', targetDate: '2026-01-08' },
      { source: 'tcgdex', language: 'pt', setName: 'Base', targetDate: '2026-01-20' },
    ], new Date(2026, 0, 1))

    expect(reminders).toEqual([{
      progress: progress.find((entry) => entry.language === 'en'),
      targetDate: '2026-01-08',
      daysRemaining: 7,
    }])
  })

  it('includes overdue incomplete goals with zero days remaining', () => {
    const progress = buildCollectionSetProgress(sets, collection)
    const reminders = getUpcomingExpansionGoalReminders([
      ...progress,
      { ...progress[0], ownedCards: progress[0].totalCards, missingCards: 0, percentage: 100 },
    ], [
      { source: 'tcgdex', language: 'en', setName: 'Base', targetDate: '2025-12-31' },
      { source: 'tcgdex', language: 'pt', setName: 'Base', targetDate: '2025-12-31' },
    ], new Date(2026, 0, 1))

    expect(reminders).toHaveLength(1)
    expect(reminders[0].daysRemaining).toBe(0)
  })
})
