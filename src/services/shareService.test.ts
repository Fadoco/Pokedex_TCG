import { describe, expect, it } from 'vitest'
import { defaultCollectorProfile } from '../interfaces/collector'
import type { UserCollectionItem } from '../interfaces/collection'
import { isShareSnapshot, shareService } from './shareService'

const collectionItem: UserCollectionItem = {
  key: 'tcgdex:en:swsh1-1',
  cardId: 'swsh1-1',
  source: 'tcgdex',
  language: 'en',
  name: 'Example card',
  imageSmall: 'https://cards.example/image.jpg',
  cardNumber: '1/202',
  quantity: 2,
  condition: 'Near Mint',
  finish: 'Normal',
  purchasePrice: 40,
  purchaseCurrency: 'BRL',
  storageLocation: 'Binder 3',
  notes: 'Private note',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

describe('shareService', () => {
  it('does not disclose profile fields whose visibility is disabled when sharing a collection', () => {
    const profile = {
      ...defaultCollectorProfile,
      nickname: 'private-nickname',
      name: 'Private name',
      visibility: { ...defaultCollectorProfile.visibility, collection: true },
    }

    const snapshot = shareService.createProfileSnapshot(profile, [collectionItem])
    const serialized = JSON.stringify(snapshot)

    expect(snapshot.profile).toBeUndefined()
    expect(snapshot.collection).toHaveLength(1)
    expect(serialized).not.toContain('private-nickname')
    expect(serialized).not.toContain('Private name')
    expect(serialized).not.toContain('purchasePrice')
    expect(serialized).not.toContain('Private note')
  })

  it('requires an explicitly selected public field', () => {
    expect(() => shareService.createProfileSnapshot(defaultCollectorProfile, [])).toThrow(
      'Escolha ao menos uma informação pública antes de criar o link',
    )
  })

  it('rejects unsafe image URLs in shared snapshots', () => {
    expect(isShareSnapshot({
      version: 1,
      createdAt: '2025-01-01T00:00:00.000Z',
      card: {
        id: 'card-1',
        source: 'tcgdex',
        language: 'en',
        name: 'Card',
        imageSmall: 'javascript:alert(1)',
        cardNumber: '1/1',
      },
    })).toBe(false)
  })

  it('creates a trade snapshot with only marked extra copies', () => {
    const snapshot = shareService.createTradeSnapshot([collectionItem], {
      [collectionItem.key]: 5,
    })

    expect(snapshot.title).toBe('Lista de trocas')
    expect(snapshot.collection?.[0]).toMatchObject({ id: collectionItem.cardId, quantity: 1 })
    expect(JSON.stringify(snapshot)).not.toContain('purchasePrice')
    expect(JSON.stringify(snapshot)).not.toContain('storageLocation')
    expect(JSON.stringify(snapshot)).not.toContain('Private note')
  })

  it('requires at least one marked extra copy before sharing trades', () => {
    expect(() => shareService.createTradeSnapshot([collectionItem], {}))
      .toThrow('Marque ao menos uma cópia extra')
  })
})
