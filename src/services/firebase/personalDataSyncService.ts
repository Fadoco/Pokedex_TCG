import {
  collection,
  doc,
  getDocsFromServer,
  onSnapshot,
  runTransaction,
  type Unsubscribe,
} from 'firebase/firestore'
import type { CatalogLanguage } from '../../interfaces/catalogLanguage'
import { isCatalogLanguage } from '../../interfaces/catalogLanguage'
import type { CollectorProfile } from '../../interfaces/collector'
import type { FavoriteCard } from '../../interfaces/favorite'
import { collectorProfileService, type CollectorProfileField } from '../collectorProfileService'
import { favoritesService } from '../favoritesService'
import { useAppStore } from '../../store/appStore'
import { getFirebaseClient } from './firebaseClient'
import { cloudSyncErrorMessage, type CloudSyncStatus } from './collectionSyncService'

type PersonalDataKind = 'profile' | 'favorites' | 'preferences'
type Theme = 'dark' | 'light'

interface AppPreferences {
  theme: Theme
  catalogLanguage: CatalogLanguage
}

interface CloudDataRecord {
  ownerId: string
  updatedAt: string
  value: unknown
}

interface ValidCloudDataRecord extends CloudDataRecord {
  value: CollectorProfile | FavoriteCard[] | AppPreferences
}

const preferencesStorageKey = 'pokedex-app-settings'
const localSyncTimes = new Map<string, string>()
const favoriteLimit = 1000
const cloudValueSizeLimit = 700_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isProfile(value: unknown): value is CollectorProfile {
  if (!isRecord(value)) return false
  const visibility = value.visibility
  if (!isRecord(visibility)) return false
  const visibilityKeys = ['name', 'nickname', 'bio', 'favoritePokemon', 'favoriteCard', 'collection', 'stats']
  return typeof value.name === 'string'
    && value.name.length <= 80
    && typeof value.nickname === 'string'
    && value.nickname.length <= 32
    && typeof value.bio === 'string'
    && value.bio.length <= 500
    && typeof value.favoritePokemon === 'string'
    && value.favoritePokemon.length <= 80
    && (value.startedAt === undefined || (typeof value.startedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.startedAt)))
    && (value.favoriteCard === undefined || isFavoriteCardReference(value.favoriteCard))
    && visibilityKeys.every((key) => typeof visibility[key] === 'boolean')
}

function isFavoriteCardReference(value: unknown): value is NonNullable<CollectorProfile['favoriteCard']> {
  if (!isRecord(value)) return false
  return typeof value.key === 'string'
    && typeof value.cardId === 'string'
    && (value.source === 'tcgdex' || value.source === 'pokemon-tcg')
    && typeof value.language === 'string'
    && typeof value.name === 'string'
    && typeof value.localNumber === 'string'
    && (value.setName === undefined || typeof value.setName === 'string')
    && (value.imageSmall === undefined || typeof value.imageSmall === 'string')
}

function isFavorite(value: unknown): value is FavoriteCard {
  if (!isRecord(value)) return false
  return typeof value.key === 'string'
    && typeof value.cardId === 'string'
    && (value.source === 'tcgdex' || value.source === 'pokemon-tcg')
    && typeof value.language === 'string'
    && typeof value.name === 'string'
    && typeof value.localNumber === 'string'
    && typeof value.addedAt === 'string'
    && (value.setName === undefined || typeof value.setName === 'string')
    && (value.imageSmall === undefined || typeof value.imageSmall === 'string')
}

function isPreferences(value: unknown): value is AppPreferences {
  return isRecord(value)
    && (value.theme === 'dark' || value.theme === 'light')
    && typeof value.catalogLanguage === 'string'
    && isCatalogLanguage(value.catalogLanguage)
}

function parseCloudRecord(uid: string, kind: PersonalDataKind, value: unknown): ValidCloudDataRecord {
  if (!isRecord(value)
    || value.ownerId !== uid
    || typeof value.updatedAt !== 'string'
    || !Number.isFinite(Date.parse(value.updatedAt))) {
    throw new Error('O Firebase retornou um registro pessoal inválido.')
  }
  if (kind === 'profile') {
    if (!isProfile(value.value)) throw new Error('O Firebase retornou um perfil inválido.')
    return { ownerId: uid, updatedAt: value.updatedAt, value: value.value }
  }
  if (kind === 'favorites') {
    if (!Array.isArray(value.value) || value.value.length > favoriteLimit || !value.value.every(isFavorite)) {
      throw new Error('O Firebase retornou uma lista de favoritos inválida.')
    }
    return { ownerId: uid, updatedAt: value.updatedAt, value: value.value }
  }
  if (!isPreferences(value.value)) throw new Error('O Firebase retornou preferências inválidas.')
  return { ownerId: uid, updatedAt: value.updatedAt, value: value.value }
}

function kindFromId(value: string): PersonalDataKind {
  if (value === 'profile' || value === 'favorites' || value === 'preferences') return value
  throw new Error('O Firebase retornou uma categoria pessoal desconhecida.')
}

export function mergeProfiles(
  local: CollectorProfile,
  remote: CollectorProfile,
  clearedFields: readonly CollectorProfileField[] = [],
): CollectorProfile {
  const cleared = new Set(clearedFields)
  const startedAt = cleared.has('startedAt') ? local.startedAt : local.startedAt || remote.startedAt
  const favoriteCard = cleared.has('favoriteCard') ? undefined : local.favoriteCard ?? remote.favoriteCard
  const merged: CollectorProfile = {
    ...remote,
    name: cleared.has('name') ? local.name : local.name || remote.name,
    nickname: cleared.has('nickname') ? local.nickname : local.nickname || remote.nickname,
    bio: cleared.has('bio') ? local.bio : local.bio || remote.bio,
    favoritePokemon: cleared.has('favoritePokemon') ? local.favoritePokemon : local.favoritePokemon || remote.favoritePokemon,
    visibility: local.visibility,
  }
  if (startedAt === undefined) delete merged.startedAt
  else merged.startedAt = startedAt
  if (favoriteCard === undefined) delete merged.favoriteCard
  else merged.favoriteCard = favoriteCard
  return merged
}

export function mergeFavorites(local: FavoriteCard[], remote: FavoriteCard[]) {
  const merged = new Map<string, FavoriteCard>()
  remote.forEach((favorite) => merged.set(favorite.key, favorite))
  local.forEach((favorite) => merged.set(favorite.key, favorite))
  const items = [...merged.values()].sort((left, right) => right.addedAt.localeCompare(left.addedAt))
  if (items.length > favoriteLimit || new Blob([JSON.stringify(items)]).size > cloudValueSizeLimit) {
    throw new Error('Há favoritos demais para sincronizar em um único registro. Remova alguns e tente novamente.')
  }
  return items
}

function mergePreferences(local: AppPreferences, remote: AppPreferences): AppPreferences {
  return {
    theme: local.theme !== 'dark' ? local.theme : remote.theme,
    catalogLanguage: local.catalogLanguage !== 'en' ? local.catalogLanguage : remote.catalogLanguage,
  }
}

function nextTimestamp(previous?: string) {
  return new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString()
}

function syncKey(uid: string, kind: PersonalDataKind) {
  return `${uid}:${kind}`
}

function savedPreferenceExists() {
  const raw = localStorage.getItem(preferencesStorageKey)
  if (!raw) return false
  try {
    const stored: unknown = JSON.parse(raw)
    return isRecord(stored) && isRecord(stored.state)
  } catch {
    return false
  }
}

class PersonalDataSyncService {
  private uid: string | null = null
  private statusCallback: ((status: CloudSyncStatus, message?: string) => void) | null = null
  private listener: Unsubscribe | null = null
  private preferenceUnsubscribe: (() => void) | null = null
  private localHandler: (() => void) | null = null
  private favoritesHandler: (() => void) | null = null
  private onlineHandler: (() => void) | null = null
  private timers = new Map<PersonalDataKind, number>()
  private applyingRemote = false
  private initialized = false

  start(uid: string, onStatus: (status: CloudSyncStatus, message?: string) => void) {
    if (this.uid === uid) {
      this.statusCallback = onStatus
      return
    }
    this.stop()
    this.uid = uid
    this.statusCallback = onStatus
    this.localHandler = () => this.schedule('profile')
    this.favoritesHandler = () => this.schedule('favorites')
    window.addEventListener('pokedex:collector-profile-changed', this.localHandler)
    window.addEventListener('pokedex:favorites-changed', this.favoritesHandler)
    this.preferenceUnsubscribe = useAppStore.subscribe((state, previous) => {
      if (state.theme !== previous.theme || state.catalogLanguage !== previous.catalogLanguage) {
        this.schedule('preferences')
      }
    })
    this.onlineHandler = () => { void this.syncNow().catch((error: unknown) => this.reportError(error)) }
    window.addEventListener('online', this.onlineHandler)
    void this.initialize().catch((error: unknown) => this.reportError(error))
  }

  stop() {
    if (this.localHandler) {
      window.removeEventListener('pokedex:collector-profile-changed', this.localHandler)
    }
    if (this.favoritesHandler) {
      window.removeEventListener('pokedex:favorites-changed', this.favoritesHandler)
    }
    if (this.onlineHandler) window.removeEventListener('online', this.onlineHandler)
    this.preferenceUnsubscribe?.()
    this.listener?.()
    this.timers.forEach((timer) => window.clearTimeout(timer))
    this.timers.clear()
    this.listener = null
    this.preferenceUnsubscribe = null
    this.localHandler = null
    this.favoritesHandler = null
    this.onlineHandler = null
    this.uid = null
    this.initialized = false
    this.statusCallback = null
  }

  async syncNow() {
    if (!this.uid) throw new Error('Ative a sincronização dos dados pessoais antes de sincronizar.')
    this.listener?.()
    this.listener = null
    this.initialized = false
    await this.initialize(true)
    for (const kind of ['profile', 'favorites', 'preferences'] as const) {
      await this.writeLocal(kind)
    }
  }

  private reportError(error: unknown) {
    const message = cloudSyncErrorMessage(error, 'Falha ao sincronizar dados pessoais.')
    this.statusCallback?.('error', message)
  }

  private localValue(kind: PersonalDataKind): CollectorProfile | FavoriteCard[] | AppPreferences {
    if (kind === 'profile') return collectorProfileService.get()
    if (kind === 'favorites') {
      const favorites = favoritesService.list()
      if (!favorites.every(isFavorite)) throw new Error('Os favoritos locais têm um formato inválido; corrija os dados antes de sincronizar.')
      return favorites
    }
    const state = useAppStore.getState()
    return { theme: state.theme, catalogLanguage: state.catalogLanguage }
  }

  private hasLocalValue(kind: PersonalDataKind) {
    if (kind === 'profile') return collectorProfileService.hasSavedProfile()
    if (kind === 'favorites') return favoritesService.hasSavedFavorites()
    return savedPreferenceExists()
  }

  private applyLocal(kind: PersonalDataKind, value: ValidCloudDataRecord['value']) {
    this.applyingRemote = true
    try {
      if (kind === 'profile' && isProfile(value)) collectorProfileService.save(value, { trackClearedFields: false })
      if (kind === 'favorites' && Array.isArray(value) && value.every(isFavorite)) {
        favoritesService.replace(value)
      }
      if (kind === 'preferences' && isPreferences(value)) {
        const state = useAppStore.getState()
        state.setTheme(value.theme)
        state.setCatalogLanguage(value.catalogLanguage)
      }
    } finally {
      this.applyingRemote = false
    }
    window.dispatchEvent(new CustomEvent('pokedex:personal-cloud-data-changed', { detail: { kind } }))
  }

  private schedule(kind: PersonalDataKind) {
    if (!this.uid || this.applyingRemote) return
    const priorTimer = this.timers.get(kind)
    if (priorTimer !== undefined) window.clearTimeout(priorTimer)
    const timer = window.setTimeout(() => {
      this.timers.delete(kind)
      void this.writeLocal(kind).catch((error: unknown) => this.reportError(error))
    }, 250)
    this.timers.set(kind, timer)
  }

  private async initialize(force = false) {
    const uid = this.uid
    if (!uid || (!navigator.onLine && !force)) {
      this.statusCallback?.('offline', 'Os dados pessoais permanecem neste dispositivo até a conexão voltar.')
      return
    }
    if (this.initialized && !force) return
    this.statusCallback?.('syncing', 'Mesclando perfil, favoritos e preferências com a nuvem...')
    const { db } = getFirebaseClient()
    const recordsRef = collection(db, 'users', uid, 'privateData')
    const remoteSnapshot = await getDocsFromServer(recordsRef)
    if (this.uid !== uid) return
    const remote = new Map<PersonalDataKind, ValidCloudDataRecord>()
    remoteSnapshot.docs.forEach((snapshot) => {
      const kind = kindFromId(snapshot.id)
      remote.set(kind, parseCloudRecord(uid, kind, snapshot.data()))
    })

    for (const kind of ['profile', 'favorites', 'preferences'] as const) {
      const cloud = remote.get(kind)
      const local = this.localValue(kind)
      if (!cloud) {
        const clearedFields = kind === 'profile' ? collectorProfileService.getClearedProfileFields() : []
        const written = await this.writeValue(kind, local, nextTimestamp())
        if (written && kind === 'profile') collectorProfileService.clearSyncedProfileFields(clearedFields)
        continue
      }
      if (!this.hasLocalValue(kind)) {
        this.applyLocal(kind, cloud.value)
        localSyncTimes.set(syncKey(uid, kind), cloud.updatedAt)
        continue
      }
      const clearedFields = kind === 'profile' ? collectorProfileService.getClearedProfileFields() : []
      const merged = kind === 'profile'
        ? mergeProfiles(local as CollectorProfile, cloud.value as CollectorProfile, clearedFields)
        : kind === 'favorites'
          ? mergeFavorites(local as FavoriteCard[], cloud.value as FavoriteCard[])
          : mergePreferences(local as AppPreferences, cloud.value as AppPreferences)
      const updatedAt = nextTimestamp(cloud.updatedAt)
      const written = await this.writeValue(kind, merged, updatedAt)
      if (written && kind === 'profile') collectorProfileService.clearSyncedProfileFields(clearedFields)
    }

    if (this.uid !== uid) return
    this.initialized = true
    this.listener?.()
    this.listener = onSnapshot(recordsRef, (snapshot) => {
      void this.handleRemoteSnapshot(uid, snapshot.docs)
        .catch((error: unknown) => this.reportError(error))
    }, (error) => this.reportError(error))
    this.statusCallback?.('synced', 'Perfil, favoritos e preferências sincronizados. Fotos e imagens personalizadas ainda ficam neste dispositivo.')
  }

  private async handleRemoteSnapshot(uid: string, documents: Array<{ id: string; data: () => Record<string, unknown> }>) {
    if (this.uid !== uid) return
    for (const snapshot of documents) {
      const kind = kindFromId(snapshot.id)
      const cloud = parseCloudRecord(uid, kind, snapshot.data())
      const key = syncKey(uid, kind)
      const localTimestamp = localSyncTimes.get(key)
      if (localTimestamp && Date.parse(cloud.updatedAt) <= Date.parse(localTimestamp)) continue
      this.applyLocal(kind, cloud.value)
      localSyncTimes.set(key, cloud.updatedAt)
    }
    this.statusCallback?.('synced', 'Dados pessoais sincronizados.')
  }

  private async writeLocal(kind: PersonalDataKind) {
    const uid = this.uid
    if (!uid) return
    const key = syncKey(uid, kind)
    const updatedAt = nextTimestamp(localSyncTimes.get(key))
    const clearedFields = kind === 'profile' ? collectorProfileService.getClearedProfileFields() : []
    const written = await this.writeValue(kind, this.localValue(kind), updatedAt)
    if (written && kind === 'profile') collectorProfileService.clearSyncedProfileFields(clearedFields)
  }

  private async writeValue(
    kind: PersonalDataKind,
    value: CollectorProfile | FavoriteCard[] | AppPreferences,
    updatedAt: string,
  ): Promise<boolean> {
    const uid = this.uid
    if (!uid) return false
    if (kind === 'favorites' && (value as FavoriteCard[]).length > favoriteLimit) {
      throw new Error(`A nuvem aceita até ${favoriteLimit} favoritos por conta.`)
    }
    if (new Blob([JSON.stringify(value)]).size > cloudValueSizeLimit) {
      throw new Error('Estes dados excedem o limite seguro de tamanho para sincronizar.')
    }
    const { db } = getFirebaseClient()
    const recordRef = doc(db, 'users', uid, 'privateData', kind)
    const winner = await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(recordRef)
      const cloud = snapshot.exists() ? parseCloudRecord(uid, kind, snapshot.data()) : null
      if (cloud && Date.parse(cloud.updatedAt) >= Date.parse(updatedAt)) return cloud
      const record: CloudDataRecord = { ownerId: uid, updatedAt, value }
      transaction.set(recordRef, record)
      return record as ValidCloudDataRecord
    })
    if (this.uid !== uid) return false
    localSyncTimes.set(syncKey(uid, kind), winner.updatedAt)
    if (winner.updatedAt !== updatedAt) this.applyLocal(kind, winner.value)
    this.statusCallback?.('synced', `${kind} sincronizado.`)
    return true
  }
}

export const personalDataSyncService = new PersonalDataSyncService()
