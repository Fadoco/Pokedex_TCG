import type { CollectorProfile } from '../interfaces/collector'
import { defaultCollectorProfile } from '../interfaces/collector'

const STORAGE_KEY = 'carddex:collector-profile:v1'
const CLEARED_FIELDS_KEY = 'carddex:collector-profile-cleared:v1'
export type CollectorProfileField = 'name' | 'nickname' | 'bio' | 'favoritePokemon' | 'startedAt' | 'favoriteCard'

function notifyProfileChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pokedex:collector-profile-changed'))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validFavoriteCard(value: unknown): value is NonNullable<CollectorProfile['favoriteCard']> {
  if (!isRecord(value)) return false
  return typeof value.key === 'string'
    && typeof value.cardId === 'string'
    && (value.source === 'tcgdex' || value.source === 'pokemon-tcg')
    && typeof value.language === 'string'
    && typeof value.name === 'string'
    && typeof value.localNumber === 'string'
    && (value.imageSmall === undefined || typeof value.imageSmall === 'string')
    && (value.setName === undefined || typeof value.setName === 'string')
}

export const collectorProfileService = {
  hasSavedProfile() {
    return localStorage.getItem(STORAGE_KEY) !== null
  },

  get(): CollectorProfile {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...defaultCollectorProfile, visibility: { ...defaultCollectorProfile.visibility } }
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value)) throw new Error('O perfil local esta em formato invalido')
    const visibility = isRecord(value.visibility) ? value.visibility : {}
    if (value.favoriteCard !== undefined && !validFavoriteCard(value.favoriteCard)) {
      throw new Error('A carta favorita salva no perfil esta em formato invalido')
    }
    return {
      ...defaultCollectorProfile,
      name: typeof value.name === 'string' ? value.name : '',
      nickname: typeof value.nickname === 'string' ? value.nickname : '',
      bio: typeof value.bio === 'string' ? value.bio : '',
      favoritePokemon: typeof value.favoritePokemon === 'string' ? value.favoritePokemon : '',
      startedAt: typeof value.startedAt === 'string' ? value.startedAt : undefined,
      favoriteCard: validFavoriteCard(value.favoriteCard) ? value.favoriteCard : undefined,
      visibility: {
        name: visibility.name === true,
        nickname: visibility.nickname === true,
        bio: visibility.bio === true,
        favoritePokemon: visibility.favoritePokemon === true,
        favoriteCard: visibility.favoriteCard === true,
        collection: visibility.collection === true,
        stats: visibility.stats === true,
      },
    }
  },

  getClearedProfileFields(): CollectorProfileField[] {
    const raw = localStorage.getItem(CLEARED_FIELDS_KEY)
    if (!raw) return []
    const value: unknown = JSON.parse(raw)
    const fields = new Set<CollectorProfileField>([
      'name',
      'nickname',
      'bio',
      'favoritePokemon',
      'startedAt',
      'favoriteCard',
    ])
    if (!Array.isArray(value)
      || !value.every((field) => typeof field === 'string' && fields.has(field as CollectorProfileField))) {
      throw new Error('Os campos removidos do perfil local estao invalidos')
    }
    return [...new Set(value as CollectorProfileField[])]
  },

  clearSyncedProfileFields(fields: CollectorProfileField[]) {
    const remaining = this.getClearedProfileFields().filter((field) => !fields.includes(field))
    if (remaining.length === 0) localStorage.removeItem(CLEARED_FIELDS_KEY)
    else localStorage.setItem(CLEARED_FIELDS_KEY, JSON.stringify(remaining))
  },

  save(profile: CollectorProfile, options: { trackClearedFields?: boolean } = {}): CollectorProfile {
    const previous = this.hasSavedProfile() ? this.get() : { ...defaultCollectorProfile }
    const normalized: CollectorProfile = {
      ...profile,
      name: profile.name.trim().slice(0, 80),
      nickname: profile.nickname.trim().replace(/^@+/, '').slice(0, 32),
      bio: profile.bio.trim().slice(0, 500),
      favoritePokemon: profile.favoritePokemon.trim().slice(0, 80),
      startedAt: profile.startedAt || undefined,
      visibility: { ...profile.visibility },
    }
    if (normalized.startedAt && !/^\d{4}-\d{2}-\d{2}$/.test(normalized.startedAt)) {
      throw new Error('Informe uma data válida para o início da coleção')
    }
    if (options.trackClearedFields !== false) {
      const cleared = new Set(this.getClearedProfileFields())
      const clearableFields: CollectorProfileField[] = [
        'name',
        'nickname',
        'bio',
        'favoritePokemon',
        'startedAt',
        'favoriteCard',
      ]
      for (const field of clearableFields) {
        const wasSet = field === 'favoriteCard'
          ? previous.favoriteCard !== undefined
          : Boolean(previous[field])
        const isSet = field === 'favoriteCard'
          ? normalized.favoriteCard !== undefined
          : Boolean(normalized[field])
        if (wasSet && !isSet) cleared.add(field)
        if (isSet) cleared.delete(field)
      }
      if (cleared.size > 0) localStorage.setItem(CLEARED_FIELDS_KEY, JSON.stringify([...cleared]))
      else localStorage.removeItem(CLEARED_FIELDS_KEY)
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
    notifyProfileChanged()
    return normalized
  },
}
