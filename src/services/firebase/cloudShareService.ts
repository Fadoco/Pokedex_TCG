import {
  Timestamp,
  addDoc,
  collection,
  doc,
  getDocFromServer,
  getDocs,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore'
import type { ShareSnapshot } from '../../interfaces/share'
import { isShareSnapshot } from '../shareService'
import { getFirebaseClient } from './firebaseClient'

export interface CloudShare {
  id: string
  active: boolean
  createdAt: Date
  expiresAt: Date
}

function shareUrl(shareId: string) {
  const url = new URL(import.meta.env.BASE_URL, window.location.origin)
  url.searchParams.set('shareId', shareId)
  return url.href
}

export const cloudShareService = {
  linkForShare(shareId: string) {
    return shareUrl(shareId)
  },

  async create(snapshot: ShareSnapshot, title: string) {
    const { db, auth } = getFirebaseClient()
    const user = auth.currentUser
    if (!user || !user.emailVerified) throw new Error('Entre e confirme o email para criar um link revogável.')
    if (!isShareSnapshot(snapshot)) throw new Error('Não foi possível validar os dados de compartilhamento.')
    if (new TextEncoder().encode(JSON.stringify(snapshot)).length > 700_000) {
      throw new Error('Este snapshot excede o limite seguro para um link na nuvem.')
    }

    const now = new Date()
    const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
    const serializableSnapshot = JSON.parse(JSON.stringify(snapshot)) as ShareSnapshot
    const document = await addDoc(collection(db, 'shares'), {
      ownerId: user.uid,
      title: title.slice(0, 100),
      active: true,
      createdAt: Timestamp.fromDate(now),
      expiresAt: Timestamp.fromDate(expiresAt),
      snapshot: serializableSnapshot,
    })
    return shareUrl(document.id)
  },

  async read(shareId: string) {
    if (!/^[A-Za-z0-9_-]{16,40}$/.test(shareId)) throw new Error('Este link não é válido.')
    const { db } = getFirebaseClient()
    const snapshot = await getDocFromServer(doc(db, 'shares', shareId))
    if (!snapshot.exists()) throw new Error('Este link foi revogado, expirou ou não existe.')
    const data = snapshot.data()
    const expiresAt = data.expiresAt instanceof Timestamp ? data.expiresAt.toDate() : null
    if (data.active !== true || !expiresAt || expiresAt.getTime() <= Date.now()) {
      throw new Error('Este link foi revogado ou expirou.')
    }
    if (!isShareSnapshot(data.snapshot)) throw new Error('Os dados deste link não são válidos.')
    return data.snapshot
  },

  async listForOwner(uid: string): Promise<CloudShare[]> {
    const { db, auth } = getFirebaseClient()
    if (auth.currentUser?.uid !== uid || !auth.currentUser.emailVerified) {
      throw new Error('Confirme o email da conta para gerenciar links.')
    }
    const result = await getDocs(query(
      collection(db, 'shares'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
    ))
    return result.docs.map((entry) => {
      const data = entry.data()
      if (!(data.createdAt instanceof Timestamp) || !(data.expiresAt instanceof Timestamp)
        || typeof data.active !== 'boolean') {
        throw new Error('O Firebase retornou um link compartilhado inválido.')
      }
      const expiresAt = data.expiresAt.toDate()
      return {
        id: entry.id,
        active: data.active && expiresAt.getTime() > Date.now(),
        createdAt: data.createdAt.toDate(),
        expiresAt,
      }
    })
  },

  async revoke(uid: string, shareId: string) {
    const { db, auth } = getFirebaseClient()
    if (auth.currentUser?.uid !== uid || !auth.currentUser.emailVerified) {
      throw new Error('Confirme o email da conta para revogar links.')
    }
    await updateDoc(doc(db, 'shares', shareId), { active: false })
  },
}
