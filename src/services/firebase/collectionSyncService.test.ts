import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CollectionSyncChange, UserCollectionItem } from '../../interfaces/collection'

const firestoreState = vi.hoisted(() => ({
  documents: new Map<string, Record<string, unknown>>(),
  subscriptions: [] as Array<{ path: string; constraints: unknown[] }>,
}))

const collectionState = vi.hoisted(() => ({
  items: new Map<string, UserCollectionItem>(),
  changes: new Map<string, CollectionSyncChange>(),
}))

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...segments: string[]) => ({ path: segments.join('/') }),
  doc: (_db: unknown, ...segments: string[]) => ({ path: segments.join('/') }),
  getDocFromServer: async (reference: { path: string }) => {
    const value = firestoreState.documents.get(reference.path)
    return { exists: () => value !== undefined, data: () => value }
  },
  getDocsFromServer: async (target: {
    path?: string
    ref?: { path: string }
    constraints?: unknown[]
  }) => {
    const collectionPath = target.ref?.path ?? target.path ?? ''
    const whereConstraint = target.constraints?.find((constraint) => (
      typeof constraint === 'object'
        && constraint !== null
        && 'field' in constraint
        && constraint.field === 'revision'
    )) as { value?: number } | undefined
    const docs = [...firestoreState.documents.entries()]
      .filter(([path]) => path.startsWith(`${collectionPath}/`) && !path.slice(collectionPath.length + 1).includes('/'))
      .map(([path, value]) => ({ id: path.slice(collectionPath.length + 1), data: () => value }))
      .filter((entry) => whereConstraint?.value === undefined
        || Number(entry.data().revision ?? 0) > whereConstraint.value)
    return { docs }
  },
  onSnapshot: (
    target: { ref: { path: string }; constraints?: unknown[] },
    _next: (snapshot: { docChanges: () => Array<{ doc: { data: () => Record<string, unknown> } }> }) => void,
  ) => {
    firestoreState.subscriptions.push({ path: target.ref.path, constraints: target.constraints ?? [] })
    return () => undefined
  },
  orderBy: (field: string) => ({ field, type: 'orderBy' }),
  query: (reference: { path: string }, ...constraints: unknown[]) => ({ ref: reference, constraints }),
  runTransaction: async (
    _db: unknown,
    callback: (transaction: {
      get: (reference: { path: string }) => Promise<{ exists: () => boolean; data: () => Record<string, unknown> | undefined }>
      set: (reference: { path: string }, value: Record<string, unknown>) => void
    }) => Promise<unknown>,
  ) => {
    const writes = new Map<string, Record<string, unknown>>()
    const result = await callback({
      get: async (reference) => {
        const value = writes.get(reference.path) ?? firestoreState.documents.get(reference.path)
        return { exists: () => value !== undefined, data: () => value }
      },
      set: (reference, value) => writes.set(reference.path, value),
    })
    writes.forEach((value, path) => firestoreState.documents.set(path, value))
    return result
  },
  where: (field: string, operator: string, value: number) => ({ field, operator, value, type: 'where' }),
}))

vi.mock('./firebaseClient', () => ({
  getFirebaseClient: () => ({ db: {} }),
}))

vi.mock('../collectionService', () => ({
  collectionService: {
    list: async () => [...collectionState.items.values()],
    listSyncChanges: async () => [...collectionState.changes.values()],
    applyRemoteItem: async (item: UserCollectionItem) => { collectionState.items.set(item.key, item) },
    applyRemoteDeletion: async (key: string) => { collectionState.items.delete(key) },
    clearSyncChange: async (key: string, expectedUpdatedAt: string) => {
      if (collectionState.changes.get(key)?.updatedAt === expectedUpdatedAt) collectionState.changes.delete(key)
    },
    markHistorySynced: async () => undefined,
  },
}))

import {
  cloudSyncErrorMessage,
  collectionSyncService,
  hasConflictingCollectionChanges,
} from './collectionSyncService'

function card(key: string, updatedAt: string): UserCollectionItem {
  const [, language, cardId] = key.split(':')
  return {
    key,
    cardId,
    source: 'tcgdex',
    language,
    name: `Card ${cardId}`,
    cardNumber: '1',
    quantity: 1,
    condition: 'Near Mint',
    finish: 'Normal',
    updatedAt,
  }
}

function cloudEntry(uid: string, item: UserCollectionItem, revision?: number) {
  return {
    ownerId: uid,
    key: item.key,
    updatedAt: item.updatedAt,
    deleted: false,
    item,
    ...(revision === undefined ? {} : { revision }),
  }
}

function startAndWait(uid: string) {
  return new Promise<string>((resolve, reject) => {
    collectionSyncService.start(uid, (status, message) => {
      if (status === 'synced') resolve(message ?? '')
      if (status === 'error') reject(new Error(message))
    }, () => undefined)
  })
}

function setLocalStorage(initialValues: Array<[string, string]> = []) {
  const values = new Map(initialValues)
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  return values
}

describe('cloudSyncErrorMessage', () => {
  it('explains Firebase permission failures in Portuguese', () => {
    expect(cloudSyncErrorMessage({ code: 'permission-denied' })).toContain(
      'regras publicadas do Firestore precisam estar atualizadas',
    )
  })

  it('preserves other Firebase errors', () => {
    expect(cloudSyncErrorMessage(new Error('Falha de rede'))).toBe('Falha de rede')
  })

  it('explains connectivity and authentication failures without losing local changes', () => {
    expect(cloudSyncErrorMessage({ code: 'firestore/unavailable' })).toContain(
      'continuam salvas neste dispositivo',
    )
    expect(cloudSyncErrorMessage({ code: 'auth/network-request-failed' })).toContain('continuam salvas neste dispositivo')
    expect(cloudSyncErrorMessage({ code: 'auth/user-token-expired' })).toContain('Entre novamente')
  })

  it('points configuration failures to published rules and indexes', () => {
    expect(cloudSyncErrorMessage({ code: 'failed-precondition' })).toContain('regras e os índices')
  })
})

describe('hasConflictingCollectionChanges', () => {
  it('detects divergent local and cloud versions but ignores identical changes', () => {
    const localItem = card('tcgdex:en:shared', '2026-01-02T00:00:00.000Z')
    const remoteItem = card('tcgdex:en:shared', '2026-01-01T00:00:00.000Z')
    const local = {
      key: localItem.key,
      updatedAt: localItem.updatedAt,
      deleted: false,
      item: localItem,
    }

    expect(hasConflictingCollectionChanges(local, {
      key: remoteItem.key,
      updatedAt: remoteItem.updatedAt,
      deleted: false,
      item: remoteItem,
    })).toBe(true)
    expect(hasConflictingCollectionChanges(local, { ...local })).toBe(false)
  })
})

describe('CollectionSyncService revision migration', () => {
  beforeEach(() => {
    firestoreState.documents.clear()
    firestoreState.subscriptions.length = 0
    collectionState.items.clear()
    collectionState.changes.clear()
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('navigator', { onLine: true })
    setLocalStorage()
  })

  afterEach(() => {
    collectionSyncService.stop()
    vi.unstubAllGlobals()
  })

  it('backfills legacy documents, then subscribes from the persisted revision', async () => {
    const uid = 'collector-1'
    const firstItem = card('tcgdex:en:first', '2026-01-01T00:00:00.000Z')
    firestoreState.documents.set(
      `users/${uid}/collection/${encodeURIComponent(firstItem.key)}`,
      cloudEntry(uid, firstItem),
    )

    await startAndWait(uid)

    expect(collectionState.items.get(firstItem.key)).toEqual(firstItem)
    expect(firestoreState.documents.get(`users/${uid}/collection/${encodeURIComponent(firstItem.key)}`)?.revision).toBe(1)
    expect(firestoreState.documents.get(`users/${uid}/collectionMeta/sync`)).toEqual({
      ownerId: uid,
      revision: 1,
    })
    expect(firestoreState.subscriptions.at(-1)?.constraints).toContainEqual({
      field: 'revision',
      operator: '>',
      value: 1,
      type: 'where',
    })
  })

  it('fetches only new cloud revisions after the initial reconciliation', async () => {
    const uid = 'collector-2'
    const oldItem = card('tcgdex:en:old', '2026-01-01T00:00:00.000Z')
    const newItem = card('tcgdex:en:new', '2026-01-02T00:00:00.000Z')
    firestoreState.documents.set(`users/${uid}/collection/${encodeURIComponent(oldItem.key)}`, cloudEntry(uid, oldItem, 1))
    firestoreState.documents.set(`users/${uid}/collectionMeta/sync`, { ownerId: uid, revision: 2 })
    firestoreState.documents.set(`users/${uid}/collection/${encodeURIComponent(newItem.key)}`, cloudEntry(uid, newItem, 2))
    setLocalStorage([[`carddex:collection-sync-revision:v1:${uid}`, '1']])

    await startAndWait(uid)

    expect(collectionState.items.has(oldItem.key)).toBe(false)
    expect(collectionState.items.get(newItem.key)).toEqual(newItem)
    expect(firestoreState.subscriptions.at(-1)?.constraints).toContainEqual({
      field: 'revision',
      operator: '>',
      value: 2,
      type: 'where',
    })
  })

  it('assigns the next revision when flushing a newer pending local change', async () => {
    const uid = 'collector-3'
    const remoteItem = card('tcgdex:en:shared', '2026-01-01T00:00:00.000Z')
    const localItem = card('tcgdex:en:shared', '2026-01-02T00:00:00.000Z')
    const key = `users/${uid}/collection/${encodeURIComponent(remoteItem.key)}`
    firestoreState.documents.set(key, cloudEntry(uid, remoteItem, 1))
    firestoreState.documents.set(`users/${uid}/collectionMeta/sync`, { ownerId: uid, revision: 1 })
    collectionState.items.set(localItem.key, localItem)
    collectionState.changes.set(localItem.key, {
      key: localItem.key,
      updatedAt: localItem.updatedAt,
      deleted: false,
      item: localItem,
    })
    setLocalStorage([[`carddex:collection-sync-revision:v1:${uid}`, '1']])

    await startAndWait(uid)

    expect(firestoreState.documents.get(key)).toMatchObject({
      revision: 2,
      item: { updatedAt: localItem.updatedAt },
    })
    expect(firestoreState.documents.get(`users/${uid}/collectionMeta/sync`)).toEqual({
      ownerId: uid,
      revision: 2,
    })
    expect(collectionState.changes.has(localItem.key)).toBe(false)
  })

  it('reports a resolved local/cloud divergence and keeps the newer version', async () => {
    const uid = 'collector-4'
    const localItem = card('tcgdex:en:shared', '2026-01-02T00:00:00.000Z')
    const remoteItem = card('tcgdex:en:shared', '2026-01-01T00:00:00.000Z')
    const remotePath = `users/${uid}/collection/${encodeURIComponent(remoteItem.key)}`
    collectionState.items.set(localItem.key, localItem)
    firestoreState.documents.set(remotePath, cloudEntry(uid, remoteItem, 1))
    firestoreState.documents.set(`users/${uid}/collectionMeta/sync`, { ownerId: uid, revision: 1 })

    const message = await startAndWait(uid)

    expect(message).toContain('divergência')
    expect(collectionState.items.get(localItem.key)).toEqual(localItem)
    expect(firestoreState.documents.get(remotePath)).toMatchObject({
      item: localItem,
      revision: 2,
    })
  })
})
