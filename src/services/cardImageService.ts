import type { CatalogCard } from '../interfaces/card'

interface StoredImage {
  key: string
  blob: Blob
  name: string
  contentType: string
  savedAt: string
}

export type CardImageBackupEntry = StoredImage

const DATABASE_NAME = 'pokedex-tcg'
const DATABASE_VERSION = 12
const STORE_NAME = 'image-overrides'
const PROFILE_MEDIA_STORE_NAME = 'profile-media'
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const objectUrls = new Map<string, string>()

function imageKey(source: CatalogCard['source'], cardId: string, language: string) {
  return `${source}:${language}:${cardId}`
}

function legacyImageKey(source: CatalogCard['source'], cardId: string) {
  return `${source}:${cardId}`
}

class CardImageService {
  private databasePromise: Promise<IDBDatabase> | null = null

  private openDatabase() {
    if (!this.databasePromise) {
      this.databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
        let blockedTimer: number | undefined
        const clearBlockedTimer = () => {
          if (blockedTimer !== undefined) window.clearTimeout(blockedTimer)
        }
        request.onupgradeneeded = (event) => {
          const database = request.result
          const transaction = request.transaction
          if (!transaction) throw new Error('Transacao de atualizacao do banco indisponivel')
          if (!database.objectStoreNames.contains('metadata')) database.createObjectStore('metadata')
          let cardStore: IDBObjectStore
          if (!database.objectStoreNames.contains('cards')) {
            cardStore = database.createObjectStore('cards', { keyPath: 'dbId' })
            cardStore.createIndex('name', 'name')
            cardStore.createIndex('number', 'localNumber')
            cardStore.createIndex('setId', 'setId')
            cardStore.createIndex('rarity', 'rarity')
            cardStore.createIndex('language', 'language')
            cardStore.createIndex('sourceCardId', ['source', 'id'])
          } else {
            cardStore = transaction.objectStore('cards')
            if (!cardStore.indexNames.contains('language')) cardStore.createIndex('language', 'language')
            if (!cardStore.indexNames.contains('sourceCardId')) cardStore.createIndex('sourceCardId', ['source', 'id'])
          }
          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME, { keyPath: 'key' })
          }
          if (!database.objectStoreNames.contains('price-history')) {
            const store = database.createObjectStore('price-history', { keyPath: 'key' })
            store.createIndex('cardKey', 'cardKey')
          }
          if (!database.objectStoreNames.contains('collection-items')) {
            const store = database.createObjectStore('collection-items', { keyPath: 'key' })
            store.createIndex('updatedAt', 'updatedAt')
            store.createIndex('setName', 'setName')
            store.createIndex('language', 'language')
          }
          if (!database.objectStoreNames.contains('collection-history')) {
            const store = database.createObjectStore('collection-history', { keyPath: 'id' })
            store.createIndex('itemKey', 'itemKey')
            store.createIndex('changedAt', 'changedAt')
          }
          if (!database.objectStoreNames.contains(PROFILE_MEDIA_STORE_NAME)) {
            database.createObjectStore(PROFILE_MEDIA_STORE_NAME, { keyPath: 'key' })
          }
          if ((event as IDBVersionChangeEvent).oldVersion < 4) {
            const cursorRequest = cardStore.openCursor()
            cursorRequest.onsuccess = () => {
              const cursor = cursorRequest.result
              if (!cursor) return
              const card = cursor.value as { source: string; language?: string; id: string }
              const dbId = `${card.source}:${card.language || 'en'}:${card.id}`
              if ((cursor.value as { dbId: string }).dbId !== dbId) {
                cursor.delete()
                cardStore.put({ ...cursor.value, dbId })
              }
              cursor.continue()
            }
          }
        }
        request.onsuccess = () => {
          clearBlockedTimer()
          request.result.onversionchange = () => request.result.close()
          resolve(request.result)
        }
        request.onerror = () => {
          clearBlockedTimer()
          reject(request.error)
        }
        request.onblocked = () => {
          if (blockedTimer === undefined) {
            blockedTimer = window.setTimeout(
              () => reject(new Error('Feche outras abas do Pokedex TCG para concluir a atualizacao do armazenamento')),
              10000,
            )
          }
        }
      })
    }
    return this.databasePromise
  }

  async getUrl(source: CatalogCard['source'], cardId: string, language = 'en'): Promise<string | null> {
    const key = imageKey(source, cardId, language)
    const existing = objectUrls.get(key)
    if (existing) return existing

    const database = await this.openDatabase()
    const image = await new Promise<StoredImage | undefined>((resolve, reject) => {
      const store = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME)
      const request = store.get(key)
      request.onsuccess = () => {
        if (request.result) {
          resolve(request.result as StoredImage)
          return
        }
        if (language !== 'en') {
          resolve(undefined)
          return
        }
        const legacyRequest = store.get(legacyImageKey(source, cardId))
        legacyRequest.onsuccess = () => resolve(legacyRequest.result as StoredImage | undefined)
        legacyRequest.onerror = () => reject(legacyRequest.error)
      }
      request.onerror = () => reject(request.error)
    })
    if (!image) return null

    const url = URL.createObjectURL(image.blob)
    objectUrls.set(key, url)
    return url
  }

  async save(source: CatalogCard['source'], cardId: string, file: File, language = 'en'): Promise<void> {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw new Error('Use uma imagem JPG, PNG ou WebP')
    }
    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      throw new Error('A imagem deve ter entre 1 byte e 10 MB')
    }

    const database = await this.openDatabase()
    const key = imageKey(source, cardId, language)
    const stored: StoredImage = {
      key,
      blob: file,
      name: file.name,
      contentType: file.type,
      savedAt: new Date().toISOString(),
    }
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      transaction.objectStore(STORE_NAME).put(stored)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Salvamento da imagem foi cancelado'))
    })

    const previousUrl = objectUrls.get(key)
    if (previousUrl) URL.revokeObjectURL(previousUrl)
    objectUrls.set(key, URL.createObjectURL(file))
  }

  async remove(source: CatalogCard['source'], cardId: string, language = 'en'): Promise<void> {
    const database = await this.openDatabase()
    const key = imageKey(source, cardId, language)
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      const store = transaction.objectStore(STORE_NAME)
      store.delete(key)
      if (language === 'en') store.delete(legacyImageKey(source, cardId))
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Remocao da imagem foi cancelada'))
    })

    const previousUrl = objectUrls.get(key)
    if (previousUrl) URL.revokeObjectURL(previousUrl)
    objectUrls.delete(key)
  }

  async exportAll(): Promise<CardImageBackupEntry[]> {
    const database = await this.openDatabase()
    return new Promise<CardImageBackupEntry[]>((resolve, reject) => {
      const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll()
      request.onsuccess = () => resolve(request.result as CardImageBackupEntry[])
      request.onerror = () => reject(request.error)
    })
  }

  async importAll(entries: CardImageBackupEntry[]): Promise<void> {
    if (entries.some((entry) => (
      typeof entry.key !== 'string'
      || !(entry.blob instanceof Blob)
      || !['image/jpeg', 'image/png', 'image/webp'].includes(entry.contentType)
      || entry.blob.size === 0
      || entry.blob.size > MAX_IMAGE_BYTES
    ))) {
      throw new Error('O backup contem uma imagem de carta invalida')
    }

    const database = await this.openDatabase()
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      const store = transaction.objectStore(STORE_NAME)
      entries.forEach((entry) => store.put(entry))
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Restauracao das imagens de cartas foi cancelada'))
    })

    for (const entry of entries) {
      const previousUrl = objectUrls.get(entry.key)
      if (previousUrl) URL.revokeObjectURL(previousUrl)
      objectUrls.delete(entry.key)
    }
  }
}

export const cardImageService = new CardImageService()
