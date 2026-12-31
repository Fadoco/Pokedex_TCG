import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  type DocumentData,
  type Unsubscribe,
  where,
} from 'firebase/firestore'
import type { CollectionSyncChange, UserCollectionItem } from '../../interfaces/collection'
import { collectionService } from '../collectionService'
import { getFirebaseClient } from './firebaseClient'

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error'

interface CloudCollectionChange extends CollectionSyncChange {
  revision?: number
}

interface CollectionRevisionRecord {
  ownerId: string
  revision: number
}

const revisionStoragePrefix = 'carddex:collection-sync-revision:v1:'

export function cloudSyncErrorMessage(error: unknown, fallback = 'Falha ao sincronizar dados com a nuvem.') {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? error.code
    : undefined
  const normalizedCode = typeof code === 'string' ? code.replace(/^(?:firestore|auth)\//, '') : ''
  if (normalizedCode === 'permission-denied') {
    return 'Permissão negada pelo Firebase. As regras publicadas do Firestore precisam estar atualizadas para esta versão do CardDex.'
  }
  if (['unauthenticated', 'user-token-expired', 'id-token-expired', 'invalid-user-token'].includes(normalizedCode)) {
    return 'A sessão do Firebase expirou. Entre novamente e confirme o email para sincronizar.'
  }
  if (['unavailable', 'deadline-exceeded', 'network-request-failed'].includes(normalizedCode)) {
    return 'O Firebase está indisponível ou sem conexão. As alterações continuam salvas neste dispositivo; verifique a internet e tente novamente.'
  }
  if (normalizedCode === 'failed-precondition') {
    return 'O Firebase recusou a consulta por uma configuração ausente. Verifique as regras e os índices publicados antes de tentar novamente.'
  }
  if (normalizedCode === 'resource-exhausted') {
    return 'O limite temporário do Firebase foi atingido. Aguarde um pouco e tente sincronizar novamente.'
  }
  return error instanceof Error ? error.message : fallback
}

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
    && (value.types === undefined || (
      Array.isArray(value.types)
      && value.types.length <= 8
      && value.types.every((type) => typeof type === 'string' && type.length <= 32)
    ))
    && ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'].includes(String(value.condition))
    && typeof value.finish === 'string'
    && typeof value.updatedAt === 'string'
    && Number.isFinite(Date.parse(value.updatedAt))
}

function parseCloudChange(ownerId: string, value: DocumentData): CloudCollectionChange {
  if (value.ownerId !== ownerId
    || typeof value.key !== 'string'
    || typeof value.updatedAt !== 'string'
    || !Number.isFinite(Date.parse(value.updatedAt))
    || typeof value.deleted !== 'boolean'
    || (value.revision !== undefined && (!Number.isInteger(value.revision) || value.revision < 1))) {
    throw new Error('O Firebase retornou um registro de sincronização inválido.')
  }
  const revision = typeof value.revision === 'number' ? value.revision : undefined
  if (value.deleted) return { key: value.key, updatedAt: value.updatedAt, deleted: true, revision }
  if (!isCollectionItem(value.item) || value.item.key !== value.key) {
    throw new Error('O Firebase retornou uma carta inválida para sincronização.')
  }
  return { key: value.key, updatedAt: value.updatedAt, deleted: false, item: value.item, revision }
}

function entryForItem(item: UserCollectionItem): CollectionSyncChange {
  return { key: item.key, updatedAt: item.updatedAt, deleted: false, item }
}

export function hasConflictingCollectionChanges(
  local: CollectionSyncChange,
  remote: CollectionSyncChange,
) {
  if (local.key !== remote.key) return false
  if (local.updatedAt !== remote.updatedAt || local.deleted !== remote.deleted) return true
  if (local.deleted) return false
  if (!local.item || !remote.item) return local.item !== remote.item
  const keys = [...new Set([
    ...Object.keys(local.item),
    ...Object.keys(remote.item),
  ])] as Array<keyof UserCollectionItem>
  return keys.some((key) => JSON.stringify(local.item?.[key]) !== JSON.stringify(remote.item?.[key]))
}

function includeConflictCount(message: string, count: number) {
  if (count === 0) return message
  const details = count === 1
    ? 'Uma divergência entre o aparelho e a nuvem foi resolvida'
    : `${count} divergências entre o aparelho e a nuvem foram resolvidas`
  return `${message} ${details}; a versão mais recente foi preservada.`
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

function revisionStorageKey(uid: string) {
  return `${revisionStoragePrefix}${uid}`
}

function readRevisionCursor(uid: string): number | null {
  const raw = localStorage.getItem(revisionStorageKey(uid))
  if (raw === null) return null
  const revision = Number(raw)
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new Error('O marcador local de sincronização está inválido; não foi alterado.')
  }
  return revision
}

function saveRevisionCursor(uid: string, revision: number) {
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new Error('O Firebase retornou um número de revisão inválido.')
  }
  localStorage.setItem(revisionStorageKey(uid), String(revision))
}

function parseRevisionRecord(uid: string, value: unknown): CollectionRevisionRecord {
  if (!isRecord(value)
    || value.ownerId !== uid
    || !Number.isSafeInteger(value.revision)
    || Number(value.revision) < 0) {
    throw new Error('O Firebase retornou o marcador de revisão da coleção inválido.')
  }
  return { ownerId: uid, revision: Number(value.revision) }
}

export function preferLocalChange(local: CollectionSyncChange, remote: CollectionSyncChange) {
  return Date.parse(local.updatedAt) > Date.parse(remote.updatedAt)
}

class CollectionSyncService {
  private uid: string | null = null
  private statusCallback: ((status: CloudSyncStatus, message?: string) => void) | null = null
  private listener: Unsubscribe | null = null
  private initialization: Promise<void> | null = null
  private remoteChangeQueue: Promise<void> = Promise.resolve()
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
    const message = cloudSyncErrorMessage(error, 'Falha ao sincronizar a coleção.')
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

    const { db } = getFirebaseClient()
    const collectionRef = collection(db, 'users', uid, 'collection')
    const revisionRef = doc(db, 'users', uid, 'collectionMeta', 'sync')
    const baselineRevision = await this.ensureRevisionRecord(uid, revisionRef)
    const storedCursor = readRevisionCursor(uid)
    const incremental = storedCursor !== null && storedCursor <= baselineRevision
    const cursor = incremental ? storedCursor : null
    const remoteQuery = cursor === null
      ? collectionRef
      : query(collectionRef, where('revision', '>', cursor), orderBy('revision'))

    this.statusCallback?.(
      'syncing',
      cursor === null ? 'Mesclando a coleção local com a nuvem...' : 'Buscando alterações novas da coleção...',
    )
    const [remoteSnapshot, localItems, queuedChanges] = await Promise.all([
      getDocsFromServer(remoteQuery),
      cursor === null ? collectionService.list() : Promise.resolve([]),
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
    const remoteEntries = new Map<string, CloudCollectionChange>()
    remoteSnapshot.docs.forEach((entry) => {
      const change = parseCloudChange(uid, entry.data())
      remoteEntries.set(change.key, change)
    })
    const resolvedConflictKeys = new Set<string>()

    this.localEntries = new Map(localEntries)
    if (cursor === null) {
      const allKeys = new Set([...localEntries.keys(), ...remoteEntries.keys()])
      for (const key of allKeys) {
        if (this.uid !== uid) return
        const local = localEntries.get(key)
        const remote = remoteEntries.get(key)
        if (!local && remote) {
          const complete = remote.revision === undefined
            ? await this.ensureRemoteRevision(uid, remote)
            : remote
          await this.applyRemote(complete)
          continue
        }
        if (local && remote && hasConflictingCollectionChanges(local, remote)) {
          resolvedConflictKeys.add(key)
        }
        if (local && (!remote || preferLocalChange(local, remote))) {
          const result = await this.writeLocalChange(uid, local)
          if (result.conflictResolved) resolvedConflictKeys.add(key)
          continue
        }
        if (remote) {
          const complete = remote.revision === undefined
            ? await this.ensureRemoteRevision(uid, remote)
            : remote
          await this.applyRemote(complete)
          if (local) await collectionService.clearSyncChange(key, local.updatedAt)
        }
      }
    } else {
      for (const [key, remote] of remoteEntries) {
        if (this.uid !== uid) return
        const local = localEntries.get(key)
        if (local && hasConflictingCollectionChanges(local, remote)) {
          resolvedConflictKeys.add(key)
        }
        if (local && preferLocalChange(local, remote)) continue
        await this.applyRemote(remote)
        if (local) await collectionService.clearSyncChange(key, local.updatedAt)
      }
    }

    if (this.uid !== uid) return
    let latestRevision = cursor ?? baselineRevision
    for (const remote of remoteEntries.values()) {
      if (remote.revision !== undefined) latestRevision = Math.max(latestRevision, remote.revision)
    }

    if (cursor === null) {
      const catchupQuery = query(collectionRef, where('revision', '>', baselineRevision), orderBy('revision'))
      const catchup = await getDocsFromServer(catchupQuery)
      const pendingChanges = new Map((await collectionService.listSyncChanges()).map((change) => [change.key, change]))
      for (const entry of catchup.docs) {
        if (this.uid !== uid) return
        const remote = parseCloudChange(uid, entry.data())
        const local = pendingChanges.get(remote.key)
        if (local && hasConflictingCollectionChanges(local, remote)) {
          resolvedConflictKeys.add(remote.key)
        }
        if (local && preferLocalChange(local, remote)) continue
        await this.applyRemote(remote)
        if (local) await collectionService.clearSyncChange(local.key, local.updatedAt)
        if (remote.revision !== undefined) latestRevision = Math.max(latestRevision, remote.revision)
      }
    }

    if (this.uid !== uid) return
    const currentRevision = await this.readRevisionRecord(uid, revisionRef)
    if (currentRevision < latestRevision) {
      throw new Error('O marcador de revisão ficou atrás dos registros da coleção. Sincronize novamente.')
    }
    saveRevisionCursor(uid, latestRevision)
    this.localEntries.clear()

    this.listener?.()
    const updatesQuery = query(collectionRef, where('revision', '>', latestRevision), orderBy('revision'))
    this.listener = onSnapshot(updatesQuery, (snapshot) => {
      void this.enqueueRemoteChanges(uid, snapshot.docChanges().map((change) => change.doc.data()))
        .catch((error: unknown) => this.reportError(error))
    }, (error) => this.reportError(error))
    const flushedConflictKeys = await this.flushChanges(uid)
    flushedConflictKeys.forEach((key) => resolvedConflictKeys.add(key))
    this.statusCallback?.(
      'synced',
      includeConflictCount(
        cursor === null
          ? 'Coleção reconciliada. Alterações novas serão sincronizadas incrementalmente.'
          : 'Alterações novas da coleção sincronizadas.',
        resolvedConflictKeys.size,
      ),
    )
    this.collectionChanged?.()
  }

  private async ensureRevisionRecord(
    uid: string,
    reference: ReturnType<typeof doc>,
  ): Promise<number> {
    const { db } = getFirebaseClient()
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(reference)
      if (!snapshot.exists()) transaction.set(reference, { ownerId: uid, revision: 0 })
      else parseRevisionRecord(uid, snapshot.data())
    })
    return this.readRevisionRecord(uid, reference)
  }

  private async readRevisionRecord(uid: string, reference: ReturnType<typeof doc>): Promise<number> {
    const snapshot = await getDocFromServer(reference)
    if (!snapshot.exists()) throw new Error('O marcador de revisão da coleção não foi criado.')
    return parseRevisionRecord(uid, snapshot.data()).revision
  }

  private async ensureRemoteRevision(uid: string, change: CloudCollectionChange): Promise<CloudCollectionChange> {
    if (change.revision !== undefined) return change
    const { db } = getFirebaseClient()
    const revisionRef = doc(db, 'users', uid, 'collectionMeta', 'sync')
    const document = doc(db, 'users', uid, 'collection', encodeURIComponent(change.key))
    return runTransaction(db, async (transaction) => {
      const [metaSnapshot, itemSnapshot] = await Promise.all([
        transaction.get(revisionRef),
        transaction.get(document),
      ])
      if (!metaSnapshot.exists() || !itemSnapshot.exists()) {
        throw new Error('A coleção mudou durante a reconciliação. Tente sincronizar novamente.')
      }
      const current = parseCloudChange(uid, itemSnapshot.data())
      if (current.revision !== undefined) return current
      const currentRevision = parseRevisionRecord(uid, metaSnapshot.data()).revision
      const nextRevision = currentRevision + 1
      transaction.set(document, { ...itemSnapshot.data(), revision: nextRevision })
      transaction.set(revisionRef, { ownerId: uid, revision: nextRevision })
      return { ...current, revision: nextRevision }
    })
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
    const revisionRef = doc(db, 'users', uid, 'collectionMeta', 'sync')
    const document = doc(db, 'users', uid, 'collection', encodeURIComponent(change.key))
    const result = await runTransaction(db, async (transaction) => {
      const [metaSnapshot, itemSnapshot] = await Promise.all([
        transaction.get(revisionRef),
        transaction.get(document),
      ])
      if (!metaSnapshot.exists()) {
        throw new Error('O marcador de revisão da coleção desapareceu. Sincronize novamente.')
      }
      const currentRevision = parseRevisionRecord(uid, metaSnapshot.data()).revision
      const remote = itemSnapshot.exists() ? parseCloudChange(uid, itemSnapshot.data()) : null
      const conflictResolved = remote !== null && hasConflictingCollectionChanges(change, remote)
      if (remote && !preferLocalChange(change, remote)) {
        return { winner: remote, localWon: false, conflictResolved }
      }
      const nextRevision = currentRevision + 1
      transaction.set(document, { ...cloudDocument(uid, change), revision: nextRevision })
      transaction.set(revisionRef, { ownerId: uid, revision: nextRevision })
      return {
        winner: { ...change, revision: nextRevision },
        localWon: true,
        conflictResolved,
      }
    })

    let winnerRevision = result.winner.revision
    if (result.localWon) {
      this.localEntries.set(change.key, change)
    } else {
      const winner = result.winner.revision === undefined
        ? await this.ensureRemoteRevision(uid, result.winner)
        : result.winner
      await this.applyRemote(winner)
      winnerRevision = winner.revision
    }
    await collectionService.clearSyncChange(change.key, change.updatedAt)
    if (result.localWon) await collectionService.markHistorySynced(change.key)
    return { revision: winnerRevision, conflictResolved: result.conflictResolved }
  }

  private enqueueRemoteChanges(uid: string, documents: DocumentData[]) {
    const operation = this.remoteChangeQueue.then(() => this.handleRemoteChanges(uid, documents))
    this.remoteChangeQueue = operation.catch((error: unknown) => this.reportError(error))
    return operation
  }

  private async handleRemoteChanges(uid: string, documents: DocumentData[]) {
    if (this.uid !== uid) return
    const pending = await collectionService.listSyncChanges()
    pending.forEach((change) => this.localEntries.set(change.key, change))
    const resolvedConflictKeys = new Set<string>()
    let highestRevision = readRevisionCursor(uid) ?? 0
    for (const data of documents) {
      const remote = parseCloudChange(uid, data)
      if (remote.revision === undefined) {
        throw new Error('Uma atualização incremental chegou sem número de revisão.')
      }
      const local = this.localEntries.get(remote.key)
      if (local && hasConflictingCollectionChanges(local, remote)) {
        resolvedConflictKeys.add(remote.key)
      }
      if (local && preferLocalChange(local, remote)) {
        const result = await this.writeLocalChange(uid, local)
        if (result.conflictResolved) resolvedConflictKeys.add(remote.key)
      } else {
        await this.applyRemote(remote)
        if (local) await collectionService.clearSyncChange(local.key, local.updatedAt)
      }
      highestRevision = Math.max(highestRevision, remote.revision)
    }
    if (this.uid !== uid) return
    saveRevisionCursor(uid, highestRevision)
    this.statusCallback?.('synced', includeConflictCount('Coleção sincronizada.', resolvedConflictKeys.size))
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
    const resolvedConflictKeys = await this.flushChanges(uid)
    this.statusCallback?.(
      'synced',
      includeConflictCount('Coleção sincronizada.', new Set(resolvedConflictKeys).size),
    )
  }

  private async flushChanges(uid: string) {
    const changes = await collectionService.listSyncChanges()
    const resolvedConflictKeys = new Set<string>()
    for (const change of changes) {
      if (this.uid !== uid) return [...resolvedConflictKeys]
      this.localEntries.set(change.key, change)
      const result = await this.writeLocalChange(uid, change)
      if (result.conflictResolved) resolvedConflictKeys.add(change.key)
    }
    return [...resolvedConflictKeys]
  }
}

export const collectionSyncService = new CollectionSyncService()
