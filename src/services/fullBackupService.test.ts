import { describe, expect, it, vi } from 'vitest'
import { unzipSync, zipSync } from 'fflate'
import { defaultCollectorProfile } from '../interfaces/collector'
import type { CollectionHistoryEntry, CollectionSyncChange } from '../interfaces/collection'
import type { LocalDeck } from '../interfaces/deck'
import type { CollectionExpansionPlan } from './collectionPlanService'
import type { FullBackupDependencies } from './fullBackupService'
import { FullBackupService } from './fullBackupService'

function createDependencies(): FullBackupDependencies {
  return {
    collection: {
      createBackup: vi.fn().mockResolvedValue({
        version: 1,
        exportedAt: '2026-01-01T00:00:00.000Z',
        items: [],
      }),
      restoreBackup: vi.fn().mockResolvedValue(0),
      listSyncChanges: vi.fn().mockResolvedValue([]),
      validateSyncChanges: vi.fn((changes: unknown) => changes as CollectionSyncChange[]),
      restoreSyncChanges: vi.fn(),
      listAllHistory: vi.fn().mockResolvedValue([]),
      validateHistory: vi.fn((entries: unknown) => entries as CollectionHistoryEntry[]),
      restoreHistory: vi.fn(),
    },
    profile: {
      get: vi.fn().mockReturnValue({
        ...defaultCollectorProfile,
        visibility: { ...defaultCollectorProfile.visibility },
      }),
      save: vi.fn((profile) => profile),
    },
    favorites: {
      list: vi.fn().mockReturnValue([]),
      replace: vi.fn((favorites) => favorites),
    },
    wishlist: {
      list: vi.fn().mockReturnValue([]),
      replace: vi.fn((wishlist) => wishlist),
    },
    trades: {
      list: vi.fn().mockReturnValue({}),
      replace: vi.fn((quantities) => quantities),
    },
    comparison: {
      list: vi.fn().mockReturnValue([]),
      replace: vi.fn(),
    },
    decks: {
      list: vi.fn().mockReturnValue([]),
      validateBackup: vi.fn((decks: unknown) => decks as LocalDeck[]),
      replace: vi.fn(),
    },
    expansionPlans: {
      list: vi.fn().mockReturnValue([]),
      validateBackup: vi.fn((plans: unknown) => plans as CollectionExpansionPlan[]),
      replace: vi.fn(),
    },
    preferences: {
      read: vi.fn().mockReturnValue({
        theme: 'dark',
        catalogLanguage: 'en',
        onboardingComplete: false,
        collectionFilterPresets: [],
      }),
      write: vi.fn(),
    },
    profileMedia: {
      exportAll: vi.fn().mockResolvedValue([{
        key: 'avatar',
        blob: new Blob(['profile-image'], { type: 'image/png' }),
        contentType: 'image/png',
        savedAt: '2026-01-01T00:00:00.000Z',
      }]),
      importAll: vi.fn(),
    },
    cardImages: {
      exportAll: vi.fn().mockResolvedValue([{
        key: 'tcgdex:en:card-1',
        blob: new Blob(['card-image'], { type: 'image/jpeg' }),
        name: 'custom-card.jpg',
        contentType: 'image/jpeg',
        savedAt: '2026-01-01T00:00:00.000Z',
      }]),
      importAll: vi.fn(),
    },
  }
}

describe('FullBackupService', () => {
  it('exports and restores personal data and both kinds of local images', async () => {
    const dependencies = createDependencies()
    const service = new FullBackupService(dependencies)
    const archive = await service.export()

    expect(archive.type).toBe('application/zip')
    const result = await service.restore(new File([archive], 'carddex-backup.zip'))

    expect(result).toEqual({ itemCount: 0, fullBackup: true })
    expect(dependencies.profileMedia.importAll).toHaveBeenCalledWith([
      expect.objectContaining({ key: 'avatar', contentType: 'image/png' }),
    ])
    expect(dependencies.collection.restoreSyncChanges).toHaveBeenCalledWith([])
    expect(dependencies.collection.restoreHistory).toHaveBeenCalledWith([])
    expect(dependencies.cardImages.importAll).toHaveBeenCalledWith([
      expect.objectContaining({ key: 'tcgdex:en:card-1', contentType: 'image/jpeg' }),
    ])
    expect(dependencies.preferences.write).toHaveBeenCalledWith({
      theme: 'dark',
      catalogLanguage: 'en',
      onboardingComplete: false,
      collectionFilterPresets: [],
    })
  })

  it('includes named collection filters in the full backup and restores selected preferences', async () => {
    const dependencies = createDependencies()
    const preset = {
      id: 'preset-1',
      name: 'Trocas',
      query: '',
      condition: 'all',
      language: 'pt',
      rarity: 'all',
      type: 'all',
      setName: 'all',
      category: 'Trocas',
      finish: 'all',
      duplicatesOnly: true,
      purchasePriceMissing: false,
      groupMode: 'category',
      sortMode: 'quantity',
    }
    vi.mocked(dependencies.preferences.read).mockReturnValue({
      theme: 'dark',
      catalogLanguage: 'en',
      onboardingComplete: false,
      collectionFilterPresets: [preset],
    })
    const archive = await new FullBackupService(dependencies).export()

    await new FullBackupService(dependencies).restore(new File([archive], 'filters.zip'))

    expect(dependencies.preferences.write).toHaveBeenCalledWith(expect.objectContaining({
      collectionFilterPresets: [preset],
    }))
  })

  it('backs up pending collection deletions so they remain syncable after restore', async () => {
    const dependencies = createDependencies()
    const pendingChanges: CollectionSyncChange[] = [{
      key: 'tcgdex:en:card-1',
      updatedAt: '2026-01-02T00:00:00.000Z',
      deleted: true,
    }]
    vi.mocked(dependencies.collection.listSyncChanges).mockResolvedValue(pendingChanges)
    const service = new FullBackupService(dependencies)
    const archive = await service.export()

    await service.restore(new File([archive], 'carddex-backup.zip'))

    expect(dependencies.collection.validateSyncChanges).toHaveBeenCalledWith(pendingChanges)
    expect(dependencies.collection.restoreSyncChanges).toHaveBeenCalledWith(pendingChanges)
  })

  it('includes and restores collection history with the selected collection section', async () => {
    const dependencies = createDependencies()
    const history: CollectionHistoryEntry[] = [{
      id: 'history-1',
      itemKey: 'tcgdex:en:card-1',
      name: 'Pikachu',
      action: 'added',
      origin: 'this-device',
      syncState: 'synced',
      changedAt: '2026-01-02T00:00:00.000Z',
      snapshot: {
        quantity: 1,
        condition: 'Near Mint',
        finish: 'Normal',
        language: 'en',
        cardNumber: '1',
      },
    }]
    vi.mocked(dependencies.collection.listAllHistory).mockResolvedValue(history)
    const archive = await new FullBackupService(dependencies).export()

    await new FullBackupService(dependencies).restore(new File([archive], 'history.zip'))

    expect(dependencies.collection.validateHistory).toHaveBeenCalledWith(history)
    expect(dependencies.collection.restoreHistory).toHaveBeenCalledWith(history)
  })

  it('backs up and merges local decks and expansion goals as personal data', async () => {
    const source = createDependencies()
    const savedDeck: LocalDeck = {
      id: 'deck-backup',
      name: 'Deck salvo',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      cards: [],
    }
    const savedPlan: CollectionExpansionPlan = {
      key: 'tcgdex:en:Base Set',
      source: 'tcgdex',
      language: 'en',
      setName: 'Base Set',
      targetDate: '2026-12-30',
      updatedAt: '2026-01-02T00:00:00.000Z',
    }
    vi.mocked(source.decks.list).mockReturnValue([savedDeck])
    vi.mocked(source.expansionPlans.list).mockReturnValue([savedPlan])
    const archive = await new FullBackupService(source).export()

    const target = createDependencies()
    const localDeck: LocalDeck = { ...savedDeck, id: 'deck-local', name: 'Local' }
    const localPlan: CollectionExpansionPlan = { ...savedPlan, key: 'tcgdex:pt:Base Set', language: 'pt' }
    vi.mocked(target.decks.list).mockReturnValue([localDeck])
    vi.mocked(target.expansionPlans.list).mockReturnValue([localPlan])
    await new FullBackupService(target).restore(new File([archive], 'personal-data.zip'))

    expect(target.decks.replace).toHaveBeenCalledWith([localDeck, savedDeck])
    expect(target.expansionPlans.replace).toHaveBeenCalledWith([localPlan, savedPlan])
  })

  it('continues to restore full backup archives created with format version 2', async () => {
    const dependencies = createDependencies()
    const service = new FullBackupService(dependencies)
    const exported = await service.export()
    const files = unzipSync(new Uint8Array(await exported.arrayBuffer()))
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json'])) as Record<string, unknown>
    manifest.version = 2
    delete manifest.pendingCollectionSyncChanges
    files['manifest.json'] = new TextEncoder().encode(JSON.stringify(manifest))
    const legacyArchive = zipSync(files)
    const legacyBlob = new Blob([new Uint8Array(legacyArchive).buffer], { type: 'application/zip' })

    await expect(service.restore(new File([legacyBlob], 'carddex-backup-v2.zip')))
      .resolves.toEqual({ itemCount: 0, fullBackup: true })
    expect(dependencies.collection.restoreSyncChanges).toHaveBeenCalledWith([])
  })

  it('continues to restore version-6 archives without overwriting local saved filters', async () => {
    const dependencies = createDependencies()
    const service = new FullBackupService(dependencies)
    const exported = await service.export()
    const files = unzipSync(new Uint8Array(await exported.arrayBuffer()))
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json'])) as Record<string, unknown>
    manifest.version = 6
    const preferences = manifest.preferences as Record<string, unknown>
    delete preferences.collectionFilterPresets
    files['manifest.json'] = new TextEncoder().encode(JSON.stringify(manifest))
    const legacyArchive = zipSync(files)

    await service.restore(new File([new Uint8Array(legacyArchive).buffer], 'carddex-backup-v6.zip'))

    expect(dependencies.preferences.write).toHaveBeenCalledWith(expect.objectContaining({
      collectionFilterPresets: undefined,
    }))
  })

  it('backs up and merges local wishlist and trade quantities', async () => {
    const dependencies = createDependencies()
    const wishlistEntry = {
      key: 'tcgdex:en:card-1',
      cardId: 'card-1',
      source: 'tcgdex' as const,
      language: 'en',
      name: 'Pikachu',
      localNumber: '1/10',
      addedAt: '2026-01-01T00:00:00.000Z',
    }
    vi.mocked(dependencies.wishlist.list).mockReturnValue([wishlistEntry])
    vi.mocked(dependencies.trades.list).mockReturnValue({ 'tcgdex:en:card-1': 2 })
    const service = new FullBackupService(dependencies)
    const archive = await service.export()

    await service.restore(new File([archive], 'carddex-backup.zip'))

    expect(dependencies.wishlist.replace).toHaveBeenCalledWith([wishlistEntry])
    expect(dependencies.trades.replace).toHaveBeenCalledWith({ 'tcgdex:en:card-1': 2 })
  })

  it('merges a backup into populated local favorites, wishlist, and trade quantities', async () => {
    const source = createDependencies()
    const localFavorite = {
      key: 'tcgdex:en:local',
      cardId: 'local',
      source: 'tcgdex' as const,
      language: 'en',
      name: 'Local card',
      localNumber: '1',
      addedAt: '2026-01-01T00:00:00.000Z',
    }
    const backedUpFavorite = {
      ...localFavorite,
      key: 'tcgdex:en:backup',
      cardId: 'backup',
      name: 'Backed up card',
    }
    const localWishlist = { ...localFavorite, key: 'tcgdex:en:wanted-local' }
    const backedUpWishlist = { ...backedUpFavorite, key: 'tcgdex:en:wanted-backup' }
    vi.mocked(source.favorites.list).mockReturnValue([backedUpFavorite])
    vi.mocked(source.wishlist.list).mockReturnValue([backedUpWishlist])
    vi.mocked(source.trades.list).mockReturnValue({ 'tcgdex:en:backup': 2 })
    const archive = await new FullBackupService(source).export()

    const target = createDependencies()
    vi.mocked(target.favorites.list).mockReturnValue([localFavorite])
    vi.mocked(target.wishlist.list).mockReturnValue([localWishlist])
    vi.mocked(target.trades.list).mockReturnValue({
      'tcgdex:en:backup': 1,
      'tcgdex:en:local': 1,
    })

    await new FullBackupService(target).restore(new File([archive], 'merge.zip'))

    expect(target.favorites.replace).toHaveBeenCalledWith([localFavorite, backedUpFavorite])
    expect(target.wishlist.replace).toHaveBeenCalledWith([localWishlist, backedUpWishlist])
    expect(target.trades.replace).toHaveBeenCalledWith({
      'tcgdex:en:backup': 2,
      'tcgdex:en:local': 1,
    })
  })

  it('restores selected sections without changing unselected sections', async () => {
    const source = createDependencies()
    const archive = await new FullBackupService(source).export()
    const target = createDependencies()
    vi.mocked(target.collection.restoreBackup).mockResolvedValue(2)

    await expect(new FullBackupService(target).restore(new File([archive], 'selected.zip'), {
      collection: true,
      profile: false,
      personalData: true,
      preferences: false,
      images: false,
    })).resolves.toEqual({ itemCount: 2, fullBackup: true })

    expect(target.collection.restoreBackup).toHaveBeenCalled()
    expect(target.collection.restoreSyncChanges).toHaveBeenCalledWith([])
    expect(target.favorites.replace).toHaveBeenCalled()
    expect(target.wishlist.replace).toHaveBeenCalled()
    expect(target.trades.replace).toHaveBeenCalled()
    expect(target.comparison.replace).toHaveBeenCalled()
    expect(target.decks.replace).toHaveBeenCalledWith([])
    expect(target.expansionPlans.replace).toHaveBeenCalledWith([])
    expect(target.profile.save).not.toHaveBeenCalled()
    expect(target.preferences.write).not.toHaveBeenCalled()
    expect(target.profileMedia.importAll).not.toHaveBeenCalled()
    expect(target.cardImages.importAll).not.toHaveBeenCalled()
  })

  it('preflights image content even when image restoration is not selected', async () => {
    const dependencies = createDependencies()
    const exported = await new FullBackupService(dependencies).export()
    const files = unzipSync(new Uint8Array(await exported.arrayBuffer()))
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json'])) as {
      profileMedia: Array<{ path: string }>
    }
    delete files[manifest.profileMedia[0].path]
    files['manifest.json'] = new TextEncoder().encode(JSON.stringify(manifest))
    const archive = zipSync(files)

    await expect(new FullBackupService(dependencies).restore(
      new File([new Uint8Array(archive).buffer], 'missing-image.zip'),
      { images: false },
    )).rejects.toThrow('imagem ausente')

    expect(dependencies.collection.restoreBackup).not.toHaveBeenCalled()
    expect(dependencies.profile.save).not.toHaveBeenCalled()
    expect(dependencies.preferences.write).not.toHaveBeenCalled()
  })

  it('rejects unrecognized ZIP content instead of silently skipping it', async () => {
    const dependencies = createDependencies()
    const exported = await new FullBackupService(dependencies).export()
    const files = unzipSync(new Uint8Array(await exported.arrayBuffer()))
    files['unexpected.json'] = new TextEncoder().encode('{}')
    const archive = zipSync(files)

    await expect(new FullBackupService(dependencies).restore(
      new File([new Uint8Array(archive).buffer], 'unexpected-file.zip'),
    )).rejects.toThrow('arquivo não reconhecido')

    expect(dependencies.collection.restoreBackup).not.toHaveBeenCalled()
    expect(dependencies.profile.save).not.toHaveBeenCalled()
  })

  it('validates the sync queue before restoring any backup data', async () => {
    const dependencies = createDependencies()
    const service = new FullBackupService(dependencies)
    const archive = await service.export()
    vi.mocked(dependencies.collection.validateSyncChanges).mockImplementation(() => {
      throw new Error('Fila de sincronização inválida')
    })

    await expect(service.restore(new File([archive], 'invalid-queue.zip')))
      .rejects.toThrow('Fila de sincronização inválida')
    expect(dependencies.collection.restoreBackup).not.toHaveBeenCalled()
    expect(dependencies.profile.save).not.toHaveBeenCalled()
    expect(dependencies.profileMedia.importAll).not.toHaveBeenCalled()
  })

  it('continues to restore full backup archives created with format version 3', async () => {
    const dependencies = createDependencies()
    const service = new FullBackupService(dependencies)
    const exported = await service.export()
    const files = unzipSync(new Uint8Array(await exported.arrayBuffer()))
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json'])) as Record<string, unknown>
    manifest.version = 3
    delete manifest.wishlist
    delete manifest.tradeQuantities
    files['manifest.json'] = new TextEncoder().encode(JSON.stringify(manifest))
    const legacyArchive = zipSync(files)
    const legacyBlob = new Blob([new Uint8Array(legacyArchive).buffer], { type: 'application/zip' })

    await expect(service.restore(new File([legacyBlob], 'carddex-backup-v3.zip')))
      .resolves.toEqual({ itemCount: 0, fullBackup: true })
    expect(dependencies.wishlist.replace).toHaveBeenCalledWith([])
    expect(dependencies.trades.replace).toHaveBeenCalledWith({})
  })

  it('continues to restore wishlist and trade data from version 4 archives', async () => {
    const dependencies = createDependencies()
    const wishlist = {
      key: 'tcgdex:en:card-1',
      cardId: 'card-1',
      source: 'tcgdex' as const,
      language: 'en',
      name: 'Pikachu',
      localNumber: '1',
      addedAt: '2026-01-01T00:00:00.000Z',
    }
    vi.mocked(dependencies.wishlist.list).mockReturnValue([wishlist])
    vi.mocked(dependencies.trades.list).mockReturnValue({ [wishlist.key]: 2 })
    const exported = await new FullBackupService(dependencies).export()
    const files = unzipSync(new Uint8Array(await exported.arrayBuffer()))
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json'])) as Record<string, unknown>
    manifest.version = 4
    delete manifest.decks
    delete manifest.expansionPlans
    files['manifest.json'] = new TextEncoder().encode(JSON.stringify(manifest))
    const archive = zipSync(files)

    const target = createDependencies()
    await new FullBackupService(target).restore(
      new File([new Uint8Array(archive).buffer], 'version-4.zip'),
    )

    expect(target.wishlist.replace).toHaveBeenCalledWith([wishlist])
    expect(target.trades.replace).toHaveBeenCalledWith({ [wishlist.key]: 2 })
    expect(target.decks.replace).toHaveBeenCalledWith([])
    expect(target.expansionPlans.replace).toHaveBeenCalledWith([])
  })

  it('keeps importing legacy collection-only JSON backups', async () => {
    const dependencies = createDependencies()
    vi.mocked(dependencies.collection.restoreBackup).mockResolvedValue(3)
    const service = new FullBackupService(dependencies)
    const legacy = new File([
      JSON.stringify({ version: 1, exportedAt: '2026-01-01T00:00:00.000Z', items: [] }),
    ], 'legacy.json')

    await expect(service.restore(legacy)).resolves.toEqual({ itemCount: 3, fullBackup: false })
    expect(dependencies.profile.save).not.toHaveBeenCalled()
  })

  it('rejects a malformed archive before restoring collection data', async () => {
    const dependencies = createDependencies()
    const service = new FullBackupService(dependencies)
    const malformed = new File([new Uint8Array([0x50, 0x4b, 0x01])], 'invalid.zip')

    await expect(service.restore(malformed)).rejects.toThrow()
    expect(dependencies.collection.restoreBackup).not.toHaveBeenCalled()
  })
})
