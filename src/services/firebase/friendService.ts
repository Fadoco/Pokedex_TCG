import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  where,
  updateDoc,
} from 'firebase/firestore'
import { getFirebaseClient } from './firebaseClient'

export interface FriendRequest {
  id: string
  fromUid: string
  toUid: string
  status: 'pending' | 'accepted' | 'rejected'
  createdAt: string
}

function createInviteCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  let binary = ''
  bytes.forEach((value) => { binary += String.fromCharCode(value) })
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function requestFromDocument(id: string, value: Record<string, unknown>): FriendRequest {
  if (typeof value.fromUid !== 'string'
    || typeof value.toUid !== 'string'
    || !['pending', 'accepted', 'rejected'].includes(String(value.status))
    || typeof value.createdAt !== 'string') {
    throw new Error('O Firebase retornou um pedido de amizade inválido.')
  }
  return {
    id,
    fromUid: value.fromUid,
    toUid: value.toUid,
    status: value.status as FriendRequest['status'],
    createdAt: value.createdAt,
  }
}

export const friendService = {
  async ensureInviteCode(uid: string) {
    const { db, auth } = getFirebaseClient()
    if (auth.currentUser?.uid !== uid || !auth.currentUser.emailVerified) {
      throw new Error('Confirme o email da conta para criar um código de convite.')
    }
    const settingsRef = doc(db, 'userSettings', uid)

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const proposedCode = createInviteCode()
      const proposedRef = doc(db, 'inviteCodes', proposedCode)
      try {
        return await runTransaction(db, async (transaction) => {
          const settingsSnapshot = await transaction.get(settingsRef)
          const existingCode = settingsSnapshot.data()?.inviteCode
          if (typeof existingCode === 'string') {
            const existingRef = doc(db, 'inviteCodes', existingCode)
            const existingSnapshot = await transaction.get(existingRef)
            if (existingSnapshot.data()?.uid === uid) return existingCode
          }

          const proposedSnapshot = await transaction.get(proposedRef)
          if (proposedSnapshot.exists()) throw new Error('INVITE_CODE_COLLISION')
          transaction.set(proposedRef, { uid, createdAt: new Date().toISOString() })
          transaction.set(settingsRef, { inviteCode: proposedCode }, { merge: true })
          return proposedCode
        })
      } catch (error) {
        if (error instanceof Error && error.message === 'INVITE_CODE_COLLISION') continue
        throw error
      }
    }
    throw new Error('Não foi possível criar um código de convite único. Tente novamente.')
  },

  async sendRequest(uid: string, inviteCode: string) {
    const { db, auth } = getFirebaseClient()
    if (auth.currentUser?.uid !== uid || !auth.currentUser.emailVerified) {
      throw new Error('Confirme o email da conta para adicionar amigos.')
    }
    const normalizedCode = inviteCode.trim()
    if (normalizedCode.length !== 32) throw new Error('O código de convite deve ter 32 caracteres.')
    const codeSnapshot = await getDoc(doc(db, 'inviteCodes', normalizedCode))
    const targetUid = codeSnapshot.data()?.uid
    if (!codeSnapshot.exists() || typeof targetUid !== 'string') {
      throw new Error('Este código de convite não existe ou foi revogado.')
    }
    if (targetUid === uid) throw new Error('Não é possível adicionar a própria conta.')

    const existing = await getDocs(query(
      collection(db, 'friendRequests'),
      where('fromUid', '==', uid),
      where('toUid', '==', targetUid),
      where('status', 'in', ['pending', 'accepted']),
    ))
    if (!existing.empty) throw new Error('Já existe um pedido ou amizade com este código.')
    await addDoc(collection(db, 'friendRequests'), {
      fromUid: uid,
      toUid: targetUid,
      inviteCode: normalizedCode,
      status: 'pending',
      createdAt: new Date().toISOString(),
    })
  },

  async listIncomingRequests(uid: string) {
    const { db, auth } = getFirebaseClient()
    if (auth.currentUser?.uid !== uid) throw new Error('A conta ativa mudou. Entre novamente.')
    const snapshot = await getDocs(query(
      collection(db, 'friendRequests'),
      where('toUid', '==', uid),
      where('status', '==', 'pending'),
    ))
    return snapshot.docs.map((entry) => requestFromDocument(entry.id, entry.data()))
  },

  async listFriends(uid: string) {
    const { db, auth } = getFirebaseClient()
    if (auth.currentUser?.uid !== uid) throw new Error('A conta ativa mudou. Entre novamente.')
    const [sent, received] = await Promise.all([
      getDocs(query(collection(db, 'friendRequests'), where('fromUid', '==', uid), where('status', '==', 'accepted'))),
      getDocs(query(collection(db, 'friendRequests'), where('toUid', '==', uid), where('status', '==', 'accepted'))),
    ])
    return [...new Set([
      ...sent.docs.map((entry) => String(entry.data().toUid)),
      ...received.docs.map((entry) => String(entry.data().fromUid)),
    ])]
  },

  async respondToRequest(uid: string, requestId: string, accept: boolean) {
    const { db, auth } = getFirebaseClient()
    if (auth.currentUser?.uid !== uid || !auth.currentUser.emailVerified) {
      throw new Error('Confirme o email da conta para responder ao pedido.')
    }
    const requestRef = doc(db, 'friendRequests', requestId)
    const requestSnapshot = await getDoc(requestRef)
    const request = requestSnapshot.exists()
      ? requestFromDocument(requestSnapshot.id, requestSnapshot.data())
      : null
    if (!request || request.toUid !== uid || request.status !== 'pending') {
      throw new Error('Este pedido não está mais disponível.')
    }
    await updateDoc(requestRef, { status: accept ? 'accepted' : 'rejected' })
  },
}
