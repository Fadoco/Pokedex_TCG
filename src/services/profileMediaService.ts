export type ProfileMediaKey = 'avatar' | 'cover'

interface StoredProfileMedia {
  key: ProfileMediaKey
  blob: Blob
  contentType: string
  savedAt: string
}

export type ProfileMediaBackupEntry = StoredProfileMedia

const DATABASE_NAME = 'pokedex-tcg'
const DATABASE_VERSION = 12
const STORE_NAME = 'profile-media'
const CARD_IMAGE_STORE_NAME = 'image-overrides'
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const objectUrls = new Map<ProfileMediaKey, string>()

class ProfileMediaService {
  private databasePromise: Promise<IDBDatabase> | null = null

  private openDatabase() {
    if (!this.databasePromise) {
      this.databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
        request.onupgradeneeded = () => {
          const database = request.result
          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME, { keyPath: 'key' })
          }
          if (!database.objectStoreNames.contains(CARD_IMAGE_STORE_NAME)) {
            database.createObjectStore(CARD_IMAGE_STORE_NAME, { keyPath: 'key' })
          }
          if (!database.objectStoreNames.contains('collection-history')) {
            const store = database.createObjectStore('collection-history', { keyPath: 'id' })
            store.createIndex('itemKey', 'itemKey')
            store.createIndex('changedAt', 'changedAt')
          }
        }
        request.onsuccess = () => {
          request.result.onversionchange = () => request.result.close()
          resolve(request.result)
        }
        request.onerror = () => reject(request.error)
        request.onblocked = () => reject(new Error('Feche outras abas do CardDex para atualizar as imagens do perfil'))
      })
    }
    return this.databasePromise
  }

  async getUrl(key: ProfileMediaKey): Promise<string | null> {
    const existing = objectUrls.get(key)
    if (existing) return existing
    const database = await this.openDatabase()
    const media = await new Promise<StoredProfileMedia | undefined>((resolve, reject) => {
      const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key)
      request.onsuccess = () => resolve(request.result as StoredProfileMedia | undefined)
      request.onerror = () => reject(request.error)
    })
    if (!media) return null
    const url = URL.createObjectURL(media.blob)
    objectUrls.set(key, url)
    return url
  }

  async save(key: ProfileMediaKey, file: File): Promise<void> {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw new Error('Use uma imagem JPG, PNG ou WebP')
    }
    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      throw new Error('A imagem de perfil deve ter entre 1 byte e 5 MB')
    }
    const database = await this.openDatabase()
    const media: StoredProfileMedia = { key, blob: file, contentType: file.type, savedAt: new Date().toISOString() }
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      transaction.objectStore(STORE_NAME).put(media)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Salvamento da imagem foi cancelado'))
    })
    const previousUrl = objectUrls.get(key)
    if (previousUrl) URL.revokeObjectURL(previousUrl)
    objectUrls.set(key, URL.createObjectURL(file))
  }

  async remove(key: ProfileMediaKey): Promise<void> {
    const database = await this.openDatabase()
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

  async exportAll(): Promise<ProfileMediaBackupEntry[]> {
    const database = await this.openDatabase()
    return new Promise<ProfileMediaBackupEntry[]>((resolve, reject) => {
      const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll()
      request.onsuccess = () => resolve(request.result as ProfileMediaBackupEntry[])
      request.onerror = () => reject(request.error)
    })
  }

  async importAll(entries: ProfileMediaBackupEntry[]): Promise<void> {
    if (entries.some((entry) => (
      !['avatar', 'cover'].includes(entry.key)
      || !(entry.blob instanceof Blob)
      || !['image/jpeg', 'image/png', 'image/webp'].includes(entry.contentType)
      || entry.blob.size === 0
      || entry.blob.size > MAX_IMAGE_BYTES
    ))) {
      throw new Error('O backup contem uma imagem de perfil invalida')
    }

    const database = await this.openDatabase()
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      const store = transaction.objectStore(STORE_NAME)
      entries.forEach((entry) => store.put(entry))
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Restauracao das imagens do perfil foi cancelada'))
    })

    for (const entry of entries) {
      const previousUrl = objectUrls.get(entry.key)
      if (previousUrl) URL.revokeObjectURL(previousUrl)
      objectUrls.set(entry.key, URL.createObjectURL(entry.blob))
    }
  }
}

export const profileMediaService = new ProfileMediaService()
