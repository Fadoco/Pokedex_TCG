import { unzip, zip } from 'fflate'
import type { CollectorProfile } from '../interfaces/collector'
import type { FavoriteCard } from '../interfaces/favorite'
import type { ComparisonCard } from '../interfaces/comparison'
import type { CatalogLanguage } from '../interfaces/catalogLanguage'
import type { CollectionHistoryEntry, CollectionSyncChange } from '../interfaces/collection'
import type { LocalDeck } from '../interfaces/deck'
import { isCatalogLanguage } from '../interfaces/catalogLanguage'
import type { CollectionExpansionPlan } from './collectionPlanService'
import { collectionService } from './collectionService'
import { collectionPlanService } from './collectionPlanService'
import { deckService } from './deckService'
import { collectorProfileService } from './collectorProfileService'
import { favoritesService } from './favoritesService'
import { wishlistService } from './wishlistService'
import { tradeListService, type TradeQuantities } from './tradeListService'
import { comparisonService } from './comparisonService'
import { profileMediaService, type ProfileMediaBackupEntry, type ProfileMediaKey } from './profileMediaService'
import { cardImageService, type CardImageBackupEntry } from './cardImageService'
import {
  listCollectionFilterPresets,
  restoreCollectionFilterPresets,
  validateCollectionFilterPresets,
  type CollectionFilterPreset,
} from './collectionFilterPresets'
import { useAppStore } from '../store/appStore'

const BACKUP_FORMAT = 'carddex-full-backup'
const BACKUP_VERSION = 7
const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024
const MAX_EXPANDED_BYTES = 250 * 1024 * 1024

interface CollectionBackupV1 {
  version: number
  exportedAt: string
  items: unknown[]
}

interface AppPreferences {
  theme: 'dark' | 'light'
  catalogLanguage: CatalogLanguage
  onboardingComplete: boolean
  collectionFilterPresets?: CollectionFilterPreset[]
}

interface BackupMediaReference {
  key: string
  path: string
  contentType: string
  savedAt: string
}

interface BackupCardImageReference extends BackupMediaReference {
  name: string
}

interface FullBackupManifest {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  exportedAt: string
  collection: CollectionBackupV1
  profile: CollectorProfile
  favorites: FavoriteCard[]
  wishlist: FavoriteCard[]
  tradeQuantities: TradeQuantities
  comparison: ComparisonCard[]
  decks: LocalDeck[]
  expansionPlans: CollectionExpansionPlan[]
  preferences: AppPreferences
  profileMedia: Array<BackupMediaReference & { key: ProfileMediaKey }>
  cardImages: BackupCardImageReference[]
  pendingCollectionSyncChanges: CollectionSyncChange[]
  collectionHistory: CollectionHistoryEntry[]
}

export interface FullBackupDependencies {
  collection: {
    createBackup(): Promise<CollectionBackupV1>
    restoreBackup(value: unknown): Promise<number>
    listSyncChanges(): Promise<CollectionSyncChange[]>
    validateSyncChanges(value: unknown): CollectionSyncChange[]
    restoreSyncChanges(value: unknown): Promise<void>
    listAllHistory(): Promise<CollectionHistoryEntry[]>
    validateHistory(value: unknown): CollectionHistoryEntry[]
    restoreHistory(value: unknown): Promise<void>
  }
  profile: {
    get(): CollectorProfile
    save(profile: CollectorProfile): CollectorProfile
  }
  favorites: {
    list(): FavoriteCard[]
    replace(favorites: FavoriteCard[]): FavoriteCard[]
  }
  wishlist: {
    list(): FavoriteCard[]
    replace(wishlist: FavoriteCard[]): FavoriteCard[]
  }
  trades: {
    list(): TradeQuantities
    replace(quantities: TradeQuantities): TradeQuantities
  }
  comparison: {
    list(): ComparisonCard[]
    replace(cards: ComparisonCard[]): void
  }
  decks: {
    list(): LocalDeck[]
    validateBackup(value: unknown): LocalDeck[]
    replace(decks: LocalDeck[]): void
  }
  expansionPlans: {
    list(): CollectionExpansionPlan[]
    validateBackup(value: unknown): CollectionExpansionPlan[]
    replace(plans: CollectionExpansionPlan[]): void
  }
  preferences: {
    read(): AppPreferences
    write(preferences: AppPreferences): void
  }
  profileMedia: {
    exportAll(): Promise<ProfileMediaBackupEntry[]>
    importAll(entries: ProfileMediaBackupEntry[]): Promise<void>
  }
  cardImages: {
    exportAll(): Promise<CardImageBackupEntry[]>
    importAll(entries: CardImageBackupEntry[]): Promise<void>
  }
}

export interface FullBackupRestoreOptions {
  collection?: boolean
  profile?: boolean
  personalData?: boolean
  preferences?: boolean
  images?: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isMediaReference(value: unknown): value is BackupMediaReference {
  return isRecord(value)
    && typeof value.key === 'string'
    && typeof value.path === 'string'
    && ['image/jpeg', 'image/png', 'image/webp'].includes(String(value.contentType))
    && typeof value.savedAt === 'string'
    && Number.isFinite(Date.parse(value.savedAt))
}

function isProfileMediaReference(value: unknown): value is BackupMediaReference & { key: ProfileMediaKey } {
  return isMediaReference(value) && ['avatar', 'cover'].includes(value.key)
}

function isCardImageReference(value: unknown): value is BackupCardImageReference {
  if (!isRecord(value) || !isMediaReference(value)) return false
  return typeof value.name === 'string' && value.name.length <= 255
}

function isProfile(value: unknown): value is CollectorProfile {
  if (!isRecord(value) || !isRecord(value.visibility)) return false
  const visibility = value.visibility
  const visibilityKeys = ['name', 'nickname', 'bio', 'favoritePokemon', 'favoriteCard', 'collection', 'stats']
  const favoriteCard = value.favoriteCard
  return typeof value.name === 'string'
    && typeof value.nickname === 'string'
    && typeof value.bio === 'string'
    && typeof value.favoritePokemon === 'string'
    && (value.startedAt === undefined || typeof value.startedAt === 'string')
    && (favoriteCard === undefined || (isRecord(favoriteCard)
      && typeof favoriteCard.key === 'string'
      && typeof favoriteCard.cardId === 'string'
      && (favoriteCard.source === 'tcgdex' || favoriteCard.source === 'pokemon-tcg')
      && typeof favoriteCard.language === 'string'
      && typeof favoriteCard.name === 'string'
      && typeof favoriteCard.localNumber === 'string'))
    && visibilityKeys.every((key) => typeof visibility[key] === 'boolean')
}

function isFavorite(value: unknown): value is FavoriteCard {
  return isRecord(value)
    && typeof value.key === 'string'
    && typeof value.cardId === 'string'
    && (value.source === 'tcgdex' || value.source === 'pokemon-tcg')
    && typeof value.language === 'string'
    && typeof value.name === 'string'
    && typeof value.localNumber === 'string'
    && typeof value.addedAt === 'string'
}

function isTradeQuantities(value: unknown): value is TradeQuantities {
  return isRecord(value) && Object.entries(value).every(([key, quantity]) => (
    key.length > 0 && key.length <= 400 && Number.isInteger(quantity) && Number(quantity) > 0
  ))
}

function isComparison(value: unknown): value is ComparisonCard {
  return isRecord(value)
    && typeof value.id === 'string'
    && (value.source === 'tcgdex' || value.source === 'pokemon-tcg')
    && typeof value.name === 'string'
    && typeof value.localNumber === 'string'
    && Array.isArray(value.attacks)
    && Array.isArray(value.abilities)
    && value.abilities.every((ability) => typeof ability === 'string')
    && Array.isArray(value.weaknesses)
    && value.weaknesses.every((weakness) => typeof weakness === 'string')
    && Array.isArray(value.resistances)
    && value.resistances.every((resistance) => typeof resistance === 'string')
}

function fileExtension(contentType: string) {
  if (contentType === 'image/png') return 'png'
  if (contentType === 'image/webp') return 'webp'
  return 'jpg'
}

function createArchive(files: Record<string, Uint8Array>): Promise<Blob> {
  return new Promise((resolve, reject) => {
    zip(files, { level: 1 }, (error, data) => {
      if (error) {
        reject(error)
        return
      }
      resolve(new Blob([data], { type: 'application/zip' }))
    })
  })
}

function extractArchive(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  let expandedBytes = 0
  return new Promise((resolve, reject) => {
    try {
      unzip(bytes, {
        filter: (file) => {
          const knownPath = file.name === 'manifest.json'
            || /^media\/(?:profile|cards)\/\d+\.(?:jpg|png|webp)$/.test(file.name)
          if (!knownPath) throw new Error('O backup contém um arquivo não reconhecido')
          if (file.originalSize > MAX_EXPANDED_BYTES
            || expandedBytes + file.originalSize > MAX_EXPANDED_BYTES) {
            throw new Error('O backup descompactado excede o limite seguro de 250 MB')
          }
          expandedBytes += file.originalSize
          return true
        },
      }, (error, files) => {
        if (error) {
          reject(error)
          return
        }
        resolve(files)
      })
    } catch (error) {
      reject(error)
    }
  })
}

function validateManifest(value: unknown): FullBackupManifest {
  const profileMediaValues = isRecord(value) && Array.isArray(value.profileMedia) ? value.profileMedia : []
  const cardImageValues = isRecord(value) && Array.isArray(value.cardImages) ? value.cardImages : []
  if (!isRecord(value)
    || value.format !== BACKUP_FORMAT
    || !(value.version === 2
      || value.version === 3
      || value.version === 4
      || value.version === 5
      || value.version === 6
      || value.version === BACKUP_VERSION)
    || typeof value.exportedAt !== 'string'
    || !Number.isFinite(Date.parse(value.exportedAt))
    || !isRecord(value.collection)
    || value.collection.version !== 1
    || typeof value.collection.exportedAt !== 'string'
    || !Array.isArray(value.collection.items)
    || !isProfile(value.profile)
    || !Array.isArray(value.favorites)
    || !value.favorites.every(isFavorite)
    || !Array.isArray(value.comparison)
    || value.comparison.length > 3
    || !value.comparison.every(isComparison)
    || !isRecord(value.preferences)
    || (value.preferences.theme !== 'dark' && value.preferences.theme !== 'light')
    || typeof value.preferences.catalogLanguage !== 'string'
    || !isCatalogLanguage(value.preferences.catalogLanguage)
    || typeof value.preferences.onboardingComplete !== 'boolean'
    || !Array.isArray(value.profileMedia)
    || !Array.isArray(value.cardImages)
    || ((value.version === 3 || value.version === 4 || value.version === 5
      || value.version === 6 || value.version === BACKUP_VERSION)
      && !Array.isArray(value.pendingCollectionSyncChanges))
    || ((value.version === 4 || value.version === 5 || value.version === 6 || value.version === BACKUP_VERSION)
      && (!Array.isArray(value.wishlist)
        || !value.wishlist.every(isFavorite)
        || !isTradeQuantities(value.tradeQuantities)))
    || ((value.version === 5 || value.version === 6 || value.version === BACKUP_VERSION)
      && (!Array.isArray(value.decks) || !Array.isArray(value.expansionPlans)))) {
    throw new Error('O arquivo não é um backup completo CardDex compatível')
  }
  if ((value.version === 6 || value.version === BACKUP_VERSION) && !Array.isArray(value.collectionHistory)) {
    throw new Error('O arquivo não é um backup completo CardDex compatível')
  }
  if (value.version === BACKUP_VERSION && !Array.isArray(value.preferences.collectionFilterPresets)) {
    throw new Error('O arquivo não é um backup completo CardDex compatível')
  }
  const collectionFilterPresets = value.preferences.collectionFilterPresets === undefined
    ? undefined
    : validateCollectionFilterPresets(value.preferences.collectionFilterPresets)
  const profileMedia = profileMediaValues.filter(isProfileMediaReference)
  const cardImages = cardImageValues.filter(isCardImageReference)
  const profileMediaKeys = new Set(profileMedia.map((entry) => entry.key))
  const cardImagePaths = new Set(cardImages.map((entry) => entry.path))
  if (profileMedia.length !== profileMediaValues.length
    || cardImages.length !== cardImageValues.length
    || profileMediaKeys.size !== profileMedia.length
    || cardImagePaths.size !== cardImages.length
    || !profileMedia.every((entry) => /^media\/profile\/\d+\.(?:jpg|png|webp)$/.test(entry.path))
    || !cardImages.every((entry) => /^media\/cards\/\d+\.(?:jpg|png|webp)$/.test(entry.path))) {
    throw new Error('O manifesto contém referências de imagem inválidas')
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: value.exportedAt,
    collection: {
      version: 1,
      exportedAt: value.collection.exportedAt,
      items: value.collection.items,
    },
    profile: value.profile,
    favorites: value.favorites,
    wishlist: value.version === 4 || value.version === 5 || value.version === 6 || value.version === BACKUP_VERSION
      ? value.wishlist as FavoriteCard[]
      : [],
    tradeQuantities: value.version === 4 || value.version === 5 || value.version === 6 || value.version === BACKUP_VERSION
      ? value.tradeQuantities as TradeQuantities
      : {},
    comparison: value.comparison,
    decks: value.version === 5 || value.version === 6 || value.version === BACKUP_VERSION
      ? value.decks as LocalDeck[]
      : [],
    expansionPlans: value.version === 5 || value.version === 6 || value.version === BACKUP_VERSION
      ? value.expansionPlans as CollectionExpansionPlan[]
      : [],
    preferences: {
      theme: value.preferences.theme,
      catalogLanguage: value.preferences.catalogLanguage,
      onboardingComplete: value.preferences.onboardingComplete,
      collectionFilterPresets,
    },
    profileMedia,
    cardImages,
    pendingCollectionSyncChanges: value.version === 2 ? [] : value.pendingCollectionSyncChanges as CollectionSyncChange[],
    collectionHistory: value.version === 6 || value.version === BACKUP_VERSION
      ? value.collectionHistory as CollectionHistoryEntry[]
      : [],
  }
}

export class FullBackupService {
  private readonly dependencies: FullBackupDependencies

  constructor(dependencies?: FullBackupDependencies) {
    this.dependencies = dependencies ?? {
      collection: collectionService,
      profile: collectorProfileService,
      favorites: favoritesService,
      wishlist: wishlistService,
      trades: tradeListService,
      comparison: comparisonService,
      decks: deckService,
      expansionPlans: collectionPlanService,
      preferences: {
        read: () => {
          const { theme, catalogLanguage, onboardingComplete } = useAppStore.getState()
          return {
            theme,
            catalogLanguage,
            onboardingComplete,
            collectionFilterPresets: listCollectionFilterPresets(),
          }
        },
        write: ({ theme, catalogLanguage, onboardingComplete, collectionFilterPresets }) => {
          const state = useAppStore.getState()
          state.setTheme(theme)
          state.setCatalogLanguage(catalogLanguage)
          state.setOnboardingComplete(onboardingComplete)
          if (collectionFilterPresets) restoreCollectionFilterPresets(collectionFilterPresets)
        },
      },
      profileMedia: profileMediaService,
      cardImages: cardImageService,
    }
  }

  async export(): Promise<Blob> {
    const [
      collection,
      profileMedia,
      cardImages,
      pendingCollectionSyncChanges,
      collectionHistory,
      decks,
      expansionPlans,
    ] = await Promise.all([
      this.dependencies.collection.createBackup(),
      this.dependencies.profileMedia.exportAll(),
      this.dependencies.cardImages.exportAll(),
      this.dependencies.collection.listSyncChanges(),
      this.dependencies.collection.listAllHistory(),
      Promise.resolve(this.dependencies.decks.list()),
      Promise.resolve(this.dependencies.expansionPlans.list()),
    ])
    const profileReferences: Array<BackupMediaReference & { key: ProfileMediaKey }> = []
    const cardImageReferences: BackupCardImageReference[] = []
    const files: Record<string, Uint8Array> = {}
    let mediaBytes = 0

    for (const [index, entry] of profileMedia.entries()) {
      const path = `media/profile/${index}.${fileExtension(entry.contentType)}`
      const bytes = new Uint8Array(await entry.blob.arrayBuffer())
      mediaBytes += bytes.byteLength
      files[path] = bytes
      profileReferences.push({
        key: entry.key,
        path,
        contentType: entry.contentType,
        savedAt: entry.savedAt,
      })
    }

    for (const [index, entry] of cardImages.entries()) {
      const path = `media/cards/${index}.${fileExtension(entry.contentType)}`
      const bytes = new Uint8Array(await entry.blob.arrayBuffer())
      mediaBytes += bytes.byteLength
      files[path] = bytes
      cardImageReferences.push({
        key: entry.key,
        name: entry.name,
        path,
        contentType: entry.contentType,
        savedAt: entry.savedAt,
      })
    }
    if (mediaBytes > MAX_EXPANDED_BYTES) throw new Error('As imagens locais excedem o limite de 250 MB do backup')

    const manifest: FullBackupManifest = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      collection,
      profile: this.dependencies.profile.get(),
      favorites: this.dependencies.favorites.list(),
      wishlist: this.dependencies.wishlist.list(),
      tradeQuantities: this.dependencies.trades.list(),
      comparison: this.dependencies.comparison.list(),
      decks,
      expansionPlans,
      preferences: this.dependencies.preferences.read(),
      profileMedia: profileReferences,
      cardImages: cardImageReferences,
      pendingCollectionSyncChanges,
      collectionHistory,
    }
    files['manifest.json'] = new TextEncoder().encode(JSON.stringify(manifest))
    const archive = await createArchive(files)
    if (archive.size > MAX_ARCHIVE_BYTES) throw new Error('O arquivo de backup excede o limite de 200 MB')
    return archive
  }

  async restore(
    file: File,
    options: FullBackupRestoreOptions = {},
  ): Promise<{ itemCount: number; fullBackup: boolean }> {
    if (file.size === 0 || file.size > MAX_ARCHIVE_BYTES) {
      throw new Error('O backup deve ter entre 1 byte e 200 MB')
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b
    if (!isZip) {
      let legacy: unknown
      try {
        legacy = JSON.parse(new TextDecoder().decode(bytes)) as unknown
      } catch {
        throw new Error('O arquivo não é um backup JSON v1 nem um backup completo CardDex')
      }
      return {
        itemCount: await this.dependencies.collection.restoreBackup(legacy),
        fullBackup: false,
      }
    }

    const files = await extractArchive(bytes)
    const manifestBytes = files['manifest.json']
    if (!manifestBytes) throw new Error('O arquivo ZIP não contém o manifesto do backup')
    let parsedManifest: unknown
    try {
      parsedManifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as unknown
    } catch {
      throw new Error('O manifesto do backup está inválido')
    }
    const manifest = validateManifest(parsedManifest)
    const profileImages = manifest.profileMedia.map((entry) => this.readProfileMediaEntry(entry, files))
    const cardImages = manifest.cardImages.map((entry) => this.readCardImageEntry(entry, files))
    const referencedPaths = new Set([
      'manifest.json',
      ...manifest.profileMedia.map((entry) => entry.path),
      ...manifest.cardImages.map((entry) => entry.path),
    ])
    if (Object.keys(files).some((path) => !referencedPaths.has(path))) {
      throw new Error('O backup contém arquivos de imagem sem referência no manifesto')
    }
    const pendingCollectionSyncChanges = this.dependencies.collection.validateSyncChanges(
      manifest.pendingCollectionSyncChanges,
    )
    const collectionHistory = this.dependencies.collection.validateHistory(manifest.collectionHistory)
    const decks = this.dependencies.decks.validateBackup(manifest.decks)
    const expansionPlans = this.dependencies.expansionPlans.validateBackup(manifest.expansionPlans)

    const shouldRestore = (section: keyof FullBackupRestoreOptions) => options[section] !== false
    let itemCount = 0
    if (shouldRestore('collection')) {
      itemCount = await this.dependencies.collection.restoreBackup(manifest.collection)
      await this.dependencies.collection.restoreSyncChanges(pendingCollectionSyncChanges)
      await this.dependencies.collection.restoreHistory(collectionHistory)
    }
    if (shouldRestore('profile')) this.dependencies.profile.save(manifest.profile)
    if (shouldRestore('personalData')) {
      const mergedFavorites = new Map(
        this.dependencies.favorites.list().map((favorite) => [favorite.key, favorite]),
      )
      manifest.favorites.forEach((favorite) => mergedFavorites.set(favorite.key, favorite))
      this.dependencies.favorites.replace([...mergedFavorites.values()])
      const mergedWishlist = new Map(
        this.dependencies.wishlist.list().map((entry) => [entry.key, entry]),
      )
      manifest.wishlist.forEach((entry) => mergedWishlist.set(entry.key, entry))
      this.dependencies.wishlist.replace([...mergedWishlist.values()])
      const mergedTradeQuantities = { ...this.dependencies.trades.list() }
      for (const [key, quantity] of Object.entries(manifest.tradeQuantities)) {
        mergedTradeQuantities[key] = Math.max(mergedTradeQuantities[key] ?? 0, quantity)
      }
      this.dependencies.trades.replace(mergedTradeQuantities)
      this.dependencies.comparison.replace(manifest.comparison)
      const mergedDecks = new Map(this.dependencies.decks.list().map((deck) => [deck.id, deck]))
      decks.forEach((deck) => mergedDecks.set(deck.id, deck))
      this.dependencies.decks.replace([...mergedDecks.values()])
      const mergedPlans = new Map(this.dependencies.expansionPlans.list().map((plan) => [plan.key, plan]))
      expansionPlans.forEach((plan) => mergedPlans.set(plan.key, plan))
      this.dependencies.expansionPlans.replace([...mergedPlans.values()])
    }
    if (shouldRestore('preferences')) this.dependencies.preferences.write(manifest.preferences)
    if (shouldRestore('images')) {
      await this.dependencies.profileMedia.importAll(profileImages)
      await this.dependencies.cardImages.importAll(cardImages)
    }
    return { itemCount, fullBackup: true }
  }

  private readBlob(entry: BackupMediaReference, files: Record<string, Uint8Array>, maxBytes: number) {
    if (!/^media\/(?:profile|cards)\/\d+\.(?:jpg|png|webp)$/.test(entry.path)) {
      throw new Error('O backup contém um caminho de imagem inválido')
    }
    const bytes = files[entry.path]
    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
      throw new Error('O backup contém uma imagem ausente ou acima do limite permitido')
    }
    const ownedBytes = new Uint8Array(bytes.byteLength)
    ownedBytes.set(bytes)
    return new Blob([ownedBytes.buffer], { type: entry.contentType })
  }

  private readProfileMediaEntry(
    entry: BackupMediaReference & { key: ProfileMediaKey },
    files: Record<string, Uint8Array>,
  ): ProfileMediaBackupEntry {
    return {
      key: entry.key,
      blob: this.readBlob(entry, files, 5 * 1024 * 1024),
      contentType: entry.contentType,
      savedAt: entry.savedAt,
    }
  }

  private readCardImageEntry(entry: BackupCardImageReference, files: Record<string, Uint8Array>): CardImageBackupEntry {
    return {
      key: entry.key,
      blob: this.readBlob(entry, files, 10 * 1024 * 1024),
      name: entry.name,
      contentType: entry.contentType,
      savedAt: entry.savedAt,
    }
  }
}

export const fullBackupService = new FullBackupService()
