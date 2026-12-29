import type { CatalogCard } from './card'

export interface CollectorProfile {
  name: string
  nickname: string
  bio: string
  favoritePokemon: string
  startedAt?: string
  favoriteCard?: {
    key: string
    cardId: string
    source: CatalogCard['source']
    language: string
    name: string
    imageSmall?: string
    setName?: string
    localNumber: string
  }
  visibility: {
    name: boolean
    nickname: boolean
    bio: boolean
    favoritePokemon: boolean
    favoriteCard: boolean
    collection: boolean
    stats: boolean
  }
}

export const defaultCollectorProfile: CollectorProfile = {
  name: '',
  nickname: '',
  bio: '',
  favoritePokemon: '',
  visibility: {
    name: false,
    nickname: false,
    bio: false,
    favoritePokemon: false,
    favoriteCard: false,
    collection: false,
    stats: false,
  },
}
