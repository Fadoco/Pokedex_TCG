import { describe, expect, it, vi } from 'vitest'
import { unzipSync, zipSync } from 'fflate'
import { defaultCollectorProfile } from '../interfaces/collector'
import type { CollectionSyncChange } from '../interfaces/collection'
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
    comparison: {
      list: vi.fn().mockReturnValue([]),
      replace: vi.fn(),
    },
    preferences: {
      read: vi.fn().mockReturnValue({
        theme: 'dark',
        catalogLanguage: 'en',
        onboardingComplete: false,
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
    expect(dependencies.cardImages.importAll).toHaveBeenCalledWith([
      expect.objectContaining({ key: 'tcgdex:en:card-1', contentType: 'image/jpeg' }),
    ])
    expect(dependencies.preferences.write).toHaveBeenCalledWith({
      theme: 'dark',
      catalogLanguage: 'en',
      onboardingComplete: false,
    })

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
