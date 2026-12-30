import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CollectionSetProgress } from './collectionProgressService'
import { collectionPlanService } from './collectionPlanService'

const values = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => values.set(key, value),
})

const progress: CollectionSetProgress = {
  source: 'tcgdex',
  language: 'en',
  setName: 'Base Set',
  totalCards: 102,
  ownedCards: 20,
  missingCards: 82,
  percentage: 20,
}

afterEach(() => values.clear())

describe('collectionPlanService', () => {
  it('stores and updates a local expansion goal by language and set', () => {
    collectionPlanService.save(progress, '2026-12-30')
    const updated = collectionPlanService.save(progress, '2027-01-15')

    expect(collectionPlanService.list()).toEqual([updated])
    expect(updated).toMatchObject({
      key: 'tcgdex:en:Base Set',
      targetDate: '2027-01-15',
    })
  })

  it('rejects invalid dates and corrupted persisted data explicitly', () => {
    expect(() => collectionPlanService.save(progress, '2026-02-30')).toThrow('data válida')
    values.set('carddex:expansion-plans:v1', '{')
    expect(() => collectionPlanService.list()).toThrow('metas locais')
  })

  it('removes a saved goal', () => {
    const plan = collectionPlanService.save(progress, '2026-12-30')
    collectionPlanService.remove(plan.key)

    expect(collectionPlanService.list()).toEqual([])
  })
})
