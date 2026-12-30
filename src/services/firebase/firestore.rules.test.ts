import { readFileSync } from 'node:fs'
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDoc,
  setDoc,
  runTransaction,
} from 'firebase/firestore'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const projectId = 'pokedex-rules-test'
let testEnv: RulesTestEnvironment

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: readFileSync('firestore.rules', 'utf8'),
    },
  })
})

beforeEach(async () => {
  await testEnv.clearFirestore()
})

afterAll(async () => {
  await testEnv.cleanup()
})

function authenticatedDb(uid: string) {
  return testEnv.authenticatedContext(uid, { email_verified: true }).firestore()
}

describe('Firestore collection sync rules', () => {
  it('allows a verified owner to initialize and read the revision metadata', async () => {
    const db = authenticatedDb('alice')
    const metaRef = doc(db, 'users', 'alice', 'collectionMeta', 'sync')

    await assertSucceeds(setDoc(metaRef, { ownerId: 'alice', revision: 0 }))
    await expect(assertSucceeds(getDoc(metaRef))).resolves.toBeDefined()
  })

  it('rejects metadata creation owned by another user', async () => {
    const db = authenticatedDb('alice')
    const metaRef = doc(db, 'users', 'bob', 'collectionMeta', 'sync')

    await assertFails(setDoc(metaRef, { ownerId: 'bob', revision: 0 }))
  })

  it('allows an atomic revision increment and collection write', async () => {
    const db = authenticatedDb('alice')
    const metaRef = doc(db, 'users', 'alice', 'collectionMeta', 'sync')
    await setDoc(metaRef, { ownerId: 'alice', revision: 0 })

    await assertSucceeds(runTransaction(db, async (transaction) => {
      transaction.update(metaRef, { revision: 1 })
      transaction.set(doc(db, 'users', 'alice', 'collection', 'tcgdex:en:basep-1'), {
        ownerId: 'alice',
        key: 'tcgdex:en:basep-1',
        updatedAt: '2026-12-30T10:00:00.000Z',
        deleted: false,
        revision: 1,
        item: {
          key: 'tcgdex:en:basep-1',
          cardId: 'basep-1',
          source: 'tcgdex',
          language: 'en',
          name: 'Pikachu',
          cardNumber: '1',
          types: ['Lightning'],
          quantity: 2,
          condition: 'Near Mint',
          finish: 'Holo',
          updatedAt: '2026-12-30T10:00:00.000Z',
        },
      })
    }))
  })

  it('rejects a collection revision that does not match the new metadata revision', async () => {
    const db = authenticatedDb('alice')
    const metaRef = doc(db, 'users', 'alice', 'collectionMeta', 'sync')
    await setDoc(metaRef, { ownerId: 'alice', revision: 0 })

    await assertFails(setDoc(
      doc(db, 'users', 'alice', 'collection', 'tcgdex:en:basep-1'),
      {
        ownerId: 'alice',
        key: 'tcgdex:en:basep-1',
        updatedAt: '2026-12-30T10:00:00.000Z',
        deleted: false,
        revision: 1,
        item: {
          key: 'tcgdex:en:basep-1',
          cardId: 'basep-1',
          source: 'tcgdex',
          language: 'en',
          name: 'Pikachu',
          cardNumber: '1',
          quantity: 1,
          condition: 'Near Mint',
          finish: 'Normal',
          updatedAt: '2026-12-30T10:00:00.000Z',
        },
      },
    ))
  })

  it('rejects cross-user reads and collection deletion', async () => {
    const aliceDb = authenticatedDb('alice')
    const bobDb = authenticatedDb('bob')
    const metaRef = doc(aliceDb, 'users', 'alice', 'collectionMeta', 'sync')
    await setDoc(metaRef, { ownerId: 'alice', revision: 0 })

    await assertFails(getDoc(doc(bobDb, 'users', 'alice', 'collectionMeta', 'sync')))

    const itemRef = doc(aliceDb, 'users', 'alice', 'collection', 'tcgdex:en:basep-1')
    await assertFails(deleteDoc(itemRef))
  })

  it('keeps two verified accounts isolated while allowing each to read its own collection', async () => {
    const aliceDb = authenticatedDb('alice')
    const bobDb = authenticatedDb('bob')
    const aliceMeta = doc(aliceDb, 'users', 'alice', 'collectionMeta', 'sync')
    const bobMeta = doc(bobDb, 'users', 'bob', 'collectionMeta', 'sync')
    await setDoc(aliceMeta, { ownerId: 'alice', revision: 0 })
    await setDoc(bobMeta, { ownerId: 'bob', revision: 0 })

    const writeOwnedCard = async (db: ReturnType<typeof authenticatedDb>, uid: string, cardId: string) => {
      const metaRef = doc(db, 'users', uid, 'collectionMeta', 'sync')
      const itemRef = doc(db, 'users', uid, 'collection', `tcgdex:en:${cardId}`)
      await runTransaction(db, async (transaction) => {
        transaction.update(metaRef, { revision: 1 })
        transaction.set(itemRef, {
          ownerId: uid,
          key: `tcgdex:en:${cardId}`,
          updatedAt: '2026-12-30T10:00:00.000Z',
          deleted: false,
          revision: 1,
          item: {
            key: `tcgdex:en:${cardId}`,
            cardId,
            source: 'tcgdex',
            language: 'en',
            name: `${uid} card`,
            cardNumber: '1',
            quantity: 1,
            condition: 'Near Mint',
            finish: 'Normal',
            updatedAt: '2026-12-30T10:00:00.000Z',
          },
        })
      })
    }

    await writeOwnedCard(aliceDb, 'alice', 'alice-card')
    await writeOwnedCard(bobDb, 'bob', 'bob-card')

    const aliceCards = await getDocs(collection(aliceDb, 'users', 'alice', 'collection'))
    const bobCards = await getDocs(collection(bobDb, 'users', 'bob', 'collection'))

    expect(aliceCards.docs.map((entry) => entry.id)).toEqual(['tcgdex:en:alice-card'])
    expect(bobCards.docs.map((entry) => entry.id)).toEqual(['tcgdex:en:bob-card'])
    await assertFails(getDocs(collection(bobDb, 'users', 'alice', 'collection')))
  })

  it('requires a verified account', async () => {
    const unverifiedDb = testEnv.unauthenticatedContext().firestore()

    await assertFails(setDoc(
      doc(unverifiedDb, 'users', 'alice', 'collectionMeta', 'sync'),
      { ownerId: 'alice', revision: 0 },
    ))
  })
})
