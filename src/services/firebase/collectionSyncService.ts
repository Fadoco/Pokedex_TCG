import {
  collection,
  doc,
  getDocsFromServer,
  onSnapshot,
  runTransaction,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore'
import type { CollectionSyncChange, UserCollectionItem } from '../../interfaces/collection'
import { collectionService } from '../collectionService'
import { getFirebaseClient } from './firebaseClient'

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCollectionItem(value: unknown): value is UserCollectionItem {
  if (!isRecord(value)) return false
  return typeof value.key === 'string'
    && typeof value.cardId === 'string'
    && (value.source === 'tcgdex' || value.source === 'pokemon-tcg')
    && typeof value.name === 'string'
    && typeof value.cardNumber === 'string'
    && Number.isInteger(value.quantity)
    && Number(value.quantity) > 0
    && ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'].includes(String(value.condition))
    && typeof value.finish === 'string'
    && typeof value.updatedAt === 'string'
    && Number.isFinite(Date.parse(value.updatedAt))
}

function parseCloudChange(ownerId: string, value: DocumentData): CollectionSyncChange {
  if (value.ownerId !== ownerId
    || typeof value.key !== 'string'
    || typeof value.updatedAt !== 'string'
    || !Number.isFinite(Date.parse(value.updatedAt))
    || typeof value.deleted !== 'boolean') {
    throw new Error('O Firebase retornou um registro de sincronização inválido.')
  }
  if (value.deleted) return { key: value.key, updatedAt: value.updatedAt, deleted: true }
  if (!isCollectionItem(value.item) || value.item.key !== value.key) {
    throw new Error('O Firebase retornou uma carta inválida para sincronização.')
  }
  return { key: value.key, updatedAt: value.updatedAt, deleted: false, item: value.item }
}

function entryForItem(item: UserCollectionItem): CollectionSyncChange {
  return { key: item.key, updatedAt: item.updatedAt, deleted: false, item }
}

function cloudDocument(uid: string, change: CollectionSyncChange) {
  if (!change.deleted && (!change.item || change.item.key !== change.key)) {
    throw new Error('Uma alteração local não contém os dados esperados para sincronização.')
  }
  const item = change.deleted || !change.item
    ? null
    : JSON.parse(JSON.stringify(change.item)) as UserCollectionItem
  return {
    ownerId: uid,
    key: change.key,
    updatedAt: change.updatedAt,
    deleted: change.deleted,
    item,
  }
}

export function preferLocalChange(local: CollectionSyncChange, remote: CollectionSyncChange) {
  return Date.parse(local.updatedAt) > Date.parse(remote.updatedAt)
}

class CollectionSyncService {
  private uid: string | null = null
  private statusCallback: ((status: CloudSyncStatus, message?: string) => void) | null = null
  private listener: Unsubscribe | null = null
  private initialization: Promise<void> | null = null
  private localEntries = new Map<string, CollectionSyncChange>()
  private localChangeHandler: (() => void) | null = null
  private onlineHandler: (() => void) | null = null
  private collectionChanged: (() => void) | null = null

  start(
    uid: string,
    onStatus: (status: CloudSyncStatus, message?: string) => void,
    onCollectionChanged: () => void,
  ) {
    if (this.uid === uid) {
      this.statusCallback = onStatus
      this.collectionChanged = onCollectionChanged
      return
    }

    this.stop()
    this.uid = uid
    this.statusCallback = onStatus
    this.collectionChanged = onCollectionChanged
    this.localChangeHandler = () => {
      void this.flush().catch((error: unknown) => this.reportError(error))
    }
    this.onlineHandler = () => {
      this.initialization = null
      void this.initialize().catch((error: unknown) => this.reportError(error))
    }
    window.addEventListener('pokedex:collection-changed', this.localChangeHandler)
    window.addEventListener('online', this.onlineHandler)
    void this.initialize().catch((error: unknown) => this.reportError(error))
  }

  stop() {
    if (this.localChangeHandler) window.removeEventListener('pokedex:collection-changed', this.localChangeHandler)
    if (this.onlineHandler) window.removeEventListener('online', this.onlineHandler)
    this.listener?.()
    this.listener = null
    this.localChangeHandler = null
    this.onlineHandler = null
    this.uid = null
    this.initialization = null
    this.localEntries.clear()
    this.statusCallback?.('idle')
    this.statusCallback = null
    this.collectionChanged = null
  }

  async syncNow() {
    if (!this.uid) throw new Error('Ative a sincronização da coleção antes de iniciar uma atualização.')
    if (!navigator.onLine) throw new Error('Conecte-se à internet para sincronizar a coleção.')
    this.listener?.()
    this.listener = null
    this.initialization = null
    await this.initialize()
    await this.flush()
  }

  private reportError(error: unknown) {
    const message = error instanceof Error ? error.message : 'Falha ao sincronizar a coleção.'
    this.statusCallback?.('error', message)
  }

  private async initialize() {
    if (!this.uid) return
    if (this.initialization) return this.initialization
    const uid = this.uid
    this.initialization = this.initializeForUser(uid)
    try {
      await this.initialization
    } finally {
      this.initialization = null
    }
  }

  private async initializeForUser(uid: string) {
    if (!navigator.onLine) {
      this.statusCallback?.('offline', 'A coleção permanece neste dispositivo até a conexão voltar.')
      return
    }

    this.statusCallback?.('syncing', 'Mesclando a coleção local com a nuvem...')
    const { db } = getFirebaseClient()
    const collectionRef = collection(db, 'users', uid, 'collection')
    const [remoteSnapshot, localItems, queuedChanges] = await Promise.all([
      getDocsFromServer(collectionRef),
      collectionService.list(),
      collectionService.listSyncChanges(),
    ])

    const localEntries = new Map<string, CollectionSyncChange>()
    localItems.forEach((item) => localEntries.set(item.key, entryForItem(item)))
    queuedChanges.forEach((change) => {
      const current = localEntries.get(change.key)
      if (!current || preferLocalChange(change, current) || change.updatedAt === current.updatedAt) {
        localEntries.set(change.key, change)
      }
    })
    const remoteEntries = new Map<string, CollectionSyncChange>()
    remoteSnapshot.docs.forEach((entry) => {
      const change = parseCloudChange(uid, entry.data())
      remoteEntries.set(change.key, change)
    })

    this.localEntries = new Map(localEntries)
    const allKeys = new Set([...localEntries.keys(), ...remoteEntries.keys()])
    for (const key of allKeys) {
      if (this.uid !== uid) return
      const local = localEntries.get(key)
      const remote = remoteEntries.get(key)
      if (!local && remote) {
        await this.applyRemote(remote)
        continue
      }
      if (local && (!remote || preferLocalChange(local, remote))) {
        await this.writeLocalChange(uid, local)
        continue
      }
      if (remote) {
        await this.applyRemote(remote)
        if (local) await collectionService.clearSyncChange(key, local.updatedAt)
      }
    }

    if (this.uid !== uid) return
    this.listener?.()
    this.listener = onSnapshot(collectionRef, (snapshot) => {
      void this.handleRemoteChanges(uid, snapshot.docChanges().map((change) => change.doc.data()))
        .catch((error: unknown) => this.reportError(error))
    }, (error) => this.reportError(error))
    this.statusCallback?.('synced', 'Coleção sincronizada. Alterações locais serão enviadas automaticamente.')
    this.collectionChanged?.()
  }

  private async applyRemote(change: CollectionSyncChange) {
    if (change.deleted) {
      await collectionService.applyRemoteDeletion(change.key)
    } else if (change.item) {
      await collectionService.applyRemoteItem(change.item)
    }
    this.localEntries.set(change.key, change)
  }

  private async writeLocalChange(uid: string, change: CollectionSyncChange) {
    const { db } = getFirebaseClient()
    const document = doc(db, 'users', uid, 'collection', encodeURIComponent(change.key))
    const winner = await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(document)
      const remote = snapshot.exists() ? parseCloudChange(uid, snapshot.data()) : null
      if (remote && !preferLocalChange(change, remote)) return remote
      transaction.set(document, cloudDocument(uid, change))
      return change
    })

    if (winner !== change) {
      await this.applyRemote(winner)
    } else {
      this.localEntries.set(change.key, change)
    }
    await collectionService.clearSyncChange(change.key, change.updatedAt)
  }

  private async handleRemoteChanges(uid: string, documents: DocumentData[]) {
    if (this.uid !== uid) return
    for (const data of documents) {
      const remote = parseCloudChange(uid, data)
      const local = this.localEntries.get(remote.key)
      if (local && preferLocalChange(local, remote)) {
        await this.writeLocalChange(uid, local)
      } else {
        await this.applyRemote(remote)
        if (local) await collectionService.clearSyncChange(local.key, local.updatedAt)
      }
    }
    this.statusCallback?.('synced', 'Coleção sincronizada.')
    this.collectionChanged?.()
  }

  private async flush() {
    if (!this.uid) return
    const uid = this.uid
    if (!navigator.onLine) {
      this.statusCallback?.('offline', 'Alterações pendentes serão enviadas quando a conexão voltar.')
      return
    }
    if (this.initialization) await this.initialization
    if (this.uid !== uid) return
    this.statusCallback?.('syncing', 'Enviando alterações da coleção...')
    const changes = await collectionService.listSyncChanges()
    for (const change of changes) {
      if (this.uid !== uid) return
      await this.writeLocalChange(uid, change)
    }
    this.statusCallback?.('synced', 'Coleção sincronizada.')
  }
}

export const collectionSyncService = new CollectionSyncService()
