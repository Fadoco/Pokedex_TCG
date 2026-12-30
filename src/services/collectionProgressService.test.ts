import { describe, expect, it } from 'vitest'
import type { CatalogSetSummary } from '../interfaces/card'
import type { UserCollectionItem } from '../interfaces/collection'
import { buildCollectionSetProgress } from './collectionProgressService'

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

  it('does not report progress for expansions absent from the downloaded catalog', () => {
    expect(buildCollectionSetProgress([], collection)).toEqual([])
  })
})
