import { describe, expect, it } from 'vitest'
import { defaultCollectorProfile } from '../../interfaces/collector'
import type { FavoriteCard } from '../../interfaces/favorite'
import { mergeFavorites, mergeProfiles } from './personalDataSyncService'

function favorite(key: string, name: string): FavoriteCard {
  return {
    key,
    cardId: key,
    source: 'tcgdex',
    language: 'en',
    name,
    localNumber: '1',
    addedAt: '2026-01-01T00:00:00.000Z',
  }
}

describe('personalDataSyncService merge helpers', () => {
  it('merges favorites by stable key and keeps local values for duplicates', () => {
    const merged = mergeFavorites(
      [favorite('tcgdex:en:one', 'Local name'), favorite('tcgdex:en:two', 'Local card')],
      [favorite('tcgdex:en:one', 'Cloud name'), favorite('tcgdex:en:three', 'Cloud card')],
    )

    expect(merged).toHaveLength(3)
    expect(merged.find((item) => item.key === 'tcgdex:en:one')?.name).toBe('Local name')
  })

  it('preserves local sharing visibility while filling empty profile fields from cloud', () => {
    const local = {
      ...defaultCollectorProfile,
      nickname: 'local-trainer',
      favoriteCard: {
        key: 'tcgdex:en:one',
        cardId: 'one',
        source: 'tcgdex' as const,
        language: 'en',
        name: 'Local card',
        localNumber: '1',
      },
      visibility: { ...defaultCollectorProfile.visibility, name: true },
    }
    const remote = {
      ...defaultCollectorProfile,
      name: 'Cloud name',
      nickname: 'cloud-trainer',
      visibility: { ...defaultCollectorProfile.visibility, bio: true },
    }

    const merged = mergeProfiles(local, remote)

    expect(merged.name).toBe('Cloud name')
    expect(merged.nickname).toBe('local-trainer')
    expect(merged.favoriteCard).toEqual(local.favoriteCard)
    expect(merged.visibility).toEqual(local.visibility)
  })

  it('does not refill profile fields the user intentionally cleared', () => {
    const local = { ...defaultCollectorProfile, nickname: '' }
    const remote = { ...defaultCollectorProfile, nickname: 'old-trainer' }

    const merged = mergeProfiles(local, remote, ['nickname'])

    expect(merged.nickname).toBe('')
  })

  it('omits cleared optional fields instead of sending undefined to Firestore', () => {
    const local = { ...defaultCollectorProfile }
    const remote = {
      ...defaultCollectorProfile,
      startedAt: '2020-01-01',
      favoriteCard: {
        key: 'tcgdex:en:card-1',
        cardId: 'card-1',
        source: 'tcgdex' as const,
        language: 'en',
        name: 'Pikachu',
        localNumber: '1',
      },
    }

    const merged = mergeProfiles(local, remote, ['startedAt', 'favoriteCard'])

    expect(merged).not.toHaveProperty('startedAt')
    expect(merged).not.toHaveProperty('favoriteCard')
  })
})
