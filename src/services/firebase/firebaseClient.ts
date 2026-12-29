import { getApp, getApps, initializeApp } from 'firebase/app'
import type { FirebaseApp } from 'firebase/app'
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth'
import type { Auth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

export const isFirebaseConfigured = Object.values(config).every((value) => typeof value === 'string' && value.length > 0)

let client: { app: FirebaseApp; auth: Auth; db: Firestore } | null = null

export function getFirebaseClient() {
  if (!isFirebaseConfigured) {
    throw new Error('Configure as variáveis públicas do Firebase para habilitar a conta CardDex.')
  }
  if (!client) {
    const app = getApps().length > 0 ? getApp() : initializeApp(config)
    client = { app, auth: getAuth(app), db: getFirestore(app) }
  }
  return client
}

function firebaseError(error: unknown) {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return error instanceof Error ? error : new Error('Não foi possível concluir a operação da conta.')
  }
  const code = String(error.code)
  const messages: Record<string, string> = {
    'auth/email-already-in-use': 'Este email já possui uma conta CardDex.',
    'auth/invalid-credential': 'Email ou senha incorretos.',
    'auth/invalid-email': 'Informe um email válido.',
    'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
    'auth/too-many-requests': 'Muitas tentativas. Aguarde um pouco e tente novamente.',
    'auth/network-request-failed': 'Sem conexão com o Firebase. Verifique a rede e tente novamente.',
  }
  return new Error(messages[code] ?? `Falha na conta CardDex (${code}).`)
}

export const accountService = {
  subscribe(onUser: (user: User | null) => void, onError: (error: Error) => void) {
    if (!isFirebaseConfigured) {
      onUser(null)
      return () => undefined
    }
    try {
      const { auth } = getFirebaseClient()
      return onAuthStateChanged(auth, onUser, (error) => onError(firebaseError(error)))
    } catch (error) {
      onError(firebaseError(error))
      return () => undefined
    }
  },

  currentUser() {
    return isFirebaseConfigured ? getFirebaseClient().auth.currentUser : null
  },

  async createAccount(email: string, password: string) {
    try {
      const { auth } = getFirebaseClient()
      const credential = await createUserWithEmailAndPassword(auth, email.trim(), password)
      await sendEmailVerification(credential.user)
      return credential.user
    } catch (error) {
      throw firebaseError(error)
    }
  },

  async signIn(email: string, password: string) {
    try {
      const { auth } = getFirebaseClient()
      return (await signInWithEmailAndPassword(auth, email.trim(), password)).user
    } catch (error) {
      throw firebaseError(error)
    }
  },

  async resendVerification(user: User) {
    try {
      await sendEmailVerification(user)
    } catch (error) {
      throw firebaseError(error)
    }
  },

  async refreshUser(user: User) {
    try {
      await reload(user)
      return this.currentUser()
    } catch (error) {
      throw firebaseError(error)
    }
  },

  async sendPasswordReset(email: string) {
    try {
      await sendPasswordResetEmail(getFirebaseClient().auth, email.trim())
    } catch (error) {
      throw firebaseError(error)
    }
  },

  async logOut() {
    try {
      await signOut(getFirebaseClient().auth)
    } catch (error) {
      throw firebaseError(error)
    }
  },
}
