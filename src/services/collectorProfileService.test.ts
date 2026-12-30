import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { collectorProfileService } from './collectorProfileService'

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
})

beforeEach(() => storage.clear())
afterEach(() => storage.clear())

describe('collectorProfileService', () => {
  it('returns a fresh default profile when there is no saved profile', () => {
    const first = collectorProfileService.get()
    first.visibility.name = true

    expect(collectorProfileService.get().visibility.name).toBe(false)
  })

  it('rejects malformed saved profile data instead of hiding the parse error', () => {
    storage.set('carddex:collector-profile:v1', '{broken')

    expect(() => collectorProfileService.get()).toThrow()
  })

  it('rejects malformed favorite-card data', () => {
    storage.set('carddex:collector-profile:v1', JSON.stringify({
      favoriteCard: { cardId: 'without-source' },
      visibility: {},
    }))

    expect(() => collectorProfileService.get()).toThrow('carta favorita salva no perfil')
  })

  it('remembers when a saved profile field was intentionally cleared', () => {
    const saved = collectorProfileService.save({
      ...collectorProfileService.get(),
      nickname: 'trainer',
    })

    collectorProfileService.save({ ...saved, nickname: '' })

    expect(collectorProfileService.getClearedProfileFields()).toContain('nickname')
  })
})
