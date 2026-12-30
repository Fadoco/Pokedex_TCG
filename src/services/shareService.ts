import type { CollectorProfile } from '../interfaces/collector'
import type { UserCollectionItem } from '../interfaces/collection'
import type { CatalogCard } from '../interfaces/card'
import type { ShareSnapshot, SharedCard } from '../interfaces/share'
import { createTradeCards, type TradeQuantities } from './tradeListService'

function toBase64Url(value: string) {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function fromBase64Url(value: string) {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(value.length / 4) * 4, '=')
  const binary = atob(padded)
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

function sharedCard(item: UserCollectionItem): SharedCard {
  return {
    id: item.cardId,
    source: item.source,
    language: item.language ?? 'en',
    name: item.name,
    imageSmall: item.imageSmall,
    setName: item.setName,
    cardNumber: item.cardNumber,
    rarity: item.rarity,
    quantity: item.quantity,
  }
}

function cardFromCatalog(card: CatalogCard): SharedCard {
  return {
    id: card.id,
    source: card.source,
    language: card.language,
    name: card.name,
    imageSmall: card.imageSmall,
    setName: card.setName,
    cardNumber: card.localNumber,
    rarity: card.rarity,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSharedCard(value: unknown): value is SharedCard {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && value.id.length <= 160
    && (value.source === 'tcgdex' || value.source === 'pokemon-tcg')
    && typeof value.language === 'string'
    && value.language.length <= 12
    && typeof value.name === 'string'
    && value.name.length <= 200
    && typeof value.cardNumber === 'string'
    && value.cardNumber.length <= 80
    && (value.quantity === undefined || (Number.isInteger(value.quantity) && Number(value.quantity) > 0))
    && (value.imageSmall === undefined || (
      typeof value.imageSmall === 'string'
      && (() => {
        try {
          return ['http:', 'https:'].includes(new URL(value.imageSmall).protocol)
        } catch {
          return false
        }
      })()
    ))
    && (value.setName === undefined || (typeof value.setName === 'string' && value.setName.length <= 200))
    && (value.rarity === undefined || (typeof value.rarity === 'string' && value.rarity.length <= 100))
}

export function isShareSnapshot(value: unknown): value is ShareSnapshot {
  if (!isRecord(value) || value.version !== 1 || typeof value.createdAt !== 'string' || !Number.isFinite(Date.parse(value.createdAt))) return false
  if (value.title !== undefined && (typeof value.title !== 'string' || value.title.length > 100)) return false
  if (value.collection !== undefined && (!Array.isArray(value.collection) || value.collection.length > 500
    || !value.collection.every(isSharedCard))) return false
  if (value.card !== undefined && !isSharedCard(value.card)) return false
  if (value.stats !== undefined) {
    if (!isRecord(value.stats)
      || !Number.isInteger(value.stats.uniqueCards)
      || !Number.isInteger(value.stats.totalCards)
      || Number(value.stats.uniqueCards) < 0
      || Number(value.stats.totalCards) < 0) return false
  }
  if (value.profile !== undefined) {
    if (!isRecord(value.profile)) return false
    for (const key of ['name', 'nickname', 'bio', 'favoritePokemon']) {
      if (value.profile[key] !== undefined && typeof value.profile[key] !== 'string') return false
    }
    if (value.profile.favoriteCard !== undefined && !isSharedCard(value.profile.favoriteCard)) return false
  }
  if (value.card === undefined && value.collection === undefined && value.profile === undefined && value.stats === undefined) return false
  return true
}

export const shareService = {
  canCreatePublicLink() {
    return ['http:', 'https:'].includes(window.location.protocol)
      && !['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)
  },

  createProfileSnapshot(profile: CollectorProfile, items: UserCollectionItem[]): ShareSnapshot {
    const sharedProfile: NonNullable<ShareSnapshot['profile']> = {}
    if (profile.visibility.name && profile.name) sharedProfile.name = profile.name
    if (profile.visibility.nickname && profile.nickname) sharedProfile.nickname = profile.nickname
    if (profile.visibility.bio && profile.bio) sharedProfile.bio = profile.bio
    if (profile.visibility.favoritePokemon && profile.favoritePokemon) {
      sharedProfile.favoritePokemon = profile.favoritePokemon
    }
    if (profile.visibility.favoriteCard && profile.favoriteCard) {
      sharedProfile.favoriteCard = {
        id: profile.favoriteCard.cardId,
        source: profile.favoriteCard.source,
        language: profile.favoriteCard.language,
        name: profile.favoriteCard.name,
        imageSmall: profile.favoriteCard.imageSmall,
        setName: profile.favoriteCard.setName,
        cardNumber: profile.favoriteCard.localNumber,
      }
    }

    if (Object.keys(sharedProfile).length === 0 && !profile.visibility.collection && !profile.visibility.stats) {
      throw new Error('Escolha ao menos uma informação pública antes de criar o link')
    }

    const snapshot: ShareSnapshot = {
      version: 1,
      createdAt: new Date().toISOString(),
      profile: Object.keys(sharedProfile).length > 0 ? sharedProfile : undefined,
      stats: profile.visibility.stats ? {
        uniqueCards: items.length,
        totalCards: items.reduce((total, item) => total + item.quantity, 0),
      } : undefined,
      collection: profile.visibility.collection ? items.map(sharedCard) : undefined,
    }
    return snapshot
  },

  createCardSnapshot(card: CatalogCard): ShareSnapshot {
    return { version: 1, createdAt: new Date().toISOString(), card: cardFromCatalog(card) }
  },

  createTradeSnapshot(items: UserCollectionItem[], quantities: TradeQuantities): ShareSnapshot {
    const collection = createTradeCards(items, quantities)
    if (collection.length === 0) throw new Error('Marque ao menos uma cópia extra como disponível para troca')
    return {
      version: 1,
      createdAt: new Date().toISOString(),
      title: 'Lista de trocas',
      collection,
    }
  },

  createLink(snapshot: ShareSnapshot) {
    if (!isShareSnapshot(snapshot)) throw new Error('Não foi possível validar os dados de compartilhamento')
    if (!this.canCreatePublicLink()) {
      throw new Error('Publique o CardDex em um endereço HTTPS público para criar links acessíveis aos amigos')
    }
    const url = new URL(import.meta.env.BASE_URL, window.location.origin)
    url.searchParams.set('share', toBase64Url(JSON.stringify(snapshot)))
    if (url.href.length > 20000) {
      throw new Error('O álbum é grande demais para um link direto. Reduza as cartas compartilhadas ou configure sincronização em nuvem.')
    }
    return url.href
  },

  decodeLink(value: string): ShareSnapshot {
    if (!value || value.length > 20000) throw new Error('Este link de compartilhamento é inválido ou grande demais')
    let parsed: unknown
    try {
      parsed = JSON.parse(fromBase64Url(value)) as unknown
    } catch {
      throw new Error('Não foi possível ler os dados deste link')
    }
    if (!isShareSnapshot(parsed)) throw new Error('O formato deste link de compartilhamento não é compatível')
    return parsed
  },

  async shareLink(link: string, title: string) {
    if (typeof navigator.share === 'function') {
      await navigator.share({ title, text: 'Veja meu CardDex', url: link })
      return
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(link)
      return
    }
    throw new Error('Este dispositivo não oferece compartilhamento nem acesso à área de transferência')
  },
}
