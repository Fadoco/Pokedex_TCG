import type { CatalogCard } from '../interfaces/card'

interface StoredImage {
  key: string
  blob: Blob
  name: string
  contentType: string
  savedAt: string
}

const DATABASE_NAME = 'pokedex-tcg'
const STORE_NAME = 'image-overrides'
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const objectUrls = new Map<string, string>()

function imageKey(source: CatalogCard['source'], cardId: string) {
  return `${source}:${cardId}`
}

class CardImageService {
  private databasePromise: Promise<IDBDatabase> | null = null

  private openDatabase() {
    if (!this.databasePromise) {
      this.databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, 4)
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
          } else {
            cardStore = transaction.objectStore('cards')
            if (!cardStore.indexNames.contains('language')) cardStore.createIndex('language', 'language')
          }
          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME, { keyPath: 'key' })
          }
          if (!database.objectStoreNames.contains('price-history')) {
            const store = database.createObjectStore('price-history', { keyPath: 'key' })
            store.createIndex('cardKey', 'cardKey')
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

  async getUrl(source: CatalogCard['source'], cardId: string): Promise<string | null> {
    const key = imageKey(source, cardId)
    const existing = objectUrls.get(key)
    if (existing) return existing

    const database = await this.openDatabase()
    const image = await new Promise<StoredImage | undefined>((resolve, reject) => {
      const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key)
      request.onsuccess = () => resolve(request.result as StoredImage | undefined)
      request.onerror = () => reject(request.error)
    })
    if (!image) return null

    const url = URL.createObjectURL(image.blob)
    objectUrls.set(key, url)
    return url
  }

  async save(source: CatalogCard['source'], cardId: string, file: File): Promise<void> {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw new Error('Use uma imagem JPG, PNG ou WebP')
    }
    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      throw new Error('A imagem deve ter entre 1 byte e 10 MB')
    }

    const database = await this.openDatabase()
    const key = imageKey(source, cardId)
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

  async remove(source: CatalogCard['source'], cardId: string): Promise<void> {
    const database = await this.openDatabase()
    const key = imageKey(source, cardId)
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      transaction.objectStore(STORE_NAME).delete(key)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Remocao da imagem foi cancelada'))
    })

    const previousUrl = objectUrls.get(key)
    if (previousUrl) URL.revokeObjectURL(previousUrl)
    objectUrls.delete(key)
  }
}

export const cardImageService = new CardImageService()
