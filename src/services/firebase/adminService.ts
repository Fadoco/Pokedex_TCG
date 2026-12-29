import {
  Timestamp,
  addDoc,
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore'
import { getFirebaseClient } from './firebaseClient'

export type AdminCapability = 'dashboard' | 'moderate_public_links' | 'manage_catalog_prices'

export interface AdminRole {
  active: boolean
  capabilities: AdminCapability[]
}

export interface ModeratedShare {
  id: string
  ownerId: string
  title: string
  createdAt: Date
  expiresAt: Date
}

export type AdminPriceCurrency = 'BRL' | 'USD' | 'EUR' | 'JPY' | 'GBP' | 'CAD' | 'AUD'

export interface AdminPriceEntry {
  id: string
  cardId: string
  cardName: string
  amount: number
  currency: AdminPriceCurrency
  source: string
  observedAt: Date
  updatedBy: string
}

const adminCapabilities = [
  'dashboard',
  'moderate_public_links',
  'manage_catalog_prices',
] as const
const priceCurrencies = ['BRL', 'USD', 'EUR', 'JPY', 'GBP', 'CAD', 'AUD'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAdminCapability(value: unknown): value is AdminCapability {
  return typeof value === 'string' && adminCapabilities.some((capability) => capability === value)
}

function isPriceCurrency(value: unknown): value is AdminPriceCurrency {
  return typeof value === 'string' && priceCurrencies.some((currency) => currency === value)
}

export function parseAdminRole(value: unknown): AdminRole | null {
  if (value === undefined || value === null) return null
  if (!isRecord(value) || typeof value.active !== 'boolean' || !Array.isArray(value.capabilities)) {
    throw new Error('O Firebase retornou um papel administrativo inválido.')
  }
  const capabilities = value.capabilities.filter(
    (capability): capability is AdminCapability => isAdminCapability(capability),
  )
  if (capabilities.length !== value.capabilities.length) {
    throw new Error('O Firebase retornou permissões administrativas desconhecidas.')
  }
  return { active: value.active, capabilities }
}

function requireCurrentAccount(uid: string) {
  const { auth, db } = getFirebaseClient()
  if (auth.currentUser?.uid !== uid || !auth.currentUser.emailVerified) {
    throw new Error('Entre com a conta confirmada antes de abrir o painel administrativo.')
  }
  return { auth, db }
}

async function requireCapability(uid: string, capability: AdminCapability) {
  const { auth, db } = requireCurrentAccount(uid)
  const roleSnapshot = await getDoc(doc(db, 'admins', uid))
  const role = parseAdminRole(roleSnapshot.exists() ? roleSnapshot.data() : null)
  if (!role?.active || !role.capabilities.includes(capability)) {
    throw new Error('Sua conta não tem essa permissão administrativa.')
  }
  return { auth, db }
}

function priceEntryFromDocument(id: string, value: Record<string, unknown>): AdminPriceEntry {
  if (typeof value.cardId !== 'string'
    || typeof value.cardName !== 'string'
    || typeof value.amount !== 'number'
    || !Number.isFinite(value.amount)
    || !isPriceCurrency(value.currency)
    || typeof value.source !== 'string'
    || !(value.observedAt instanceof Timestamp)
    || typeof value.updatedBy !== 'string') {
    throw new Error('O Firebase retornou um registro de preço inválido.')
  }
  return {
    id,
    cardId: value.cardId,
    cardName: value.cardName,
    amount: value.amount,
    currency: value.currency,
    source: value.source,
    observedAt: value.observedAt.toDate(),
    updatedBy: value.updatedBy,
  }
}

export const adminService = {
  async getRole(uid: string) {
    const { db } = requireCurrentAccount(uid)
    const snapshot = await getDoc(doc(db, 'admins', uid))
    return parseAdminRole(snapshot.exists() ? snapshot.data() : null)
  },

  async getDashboard(uid: string) {
    const { db } = await requireCapability(uid, 'dashboard')
    const [shares, prices] = await Promise.all([
      getCountFromServer(collection(db, 'shares')),
      getCountFromServer(collection(db, 'adminPriceEntries')),
    ])
    return {
      shareCount: shares.data().count,
      priceEntryCount: prices.data().count,
    }
  },

  async listActiveShares(uid: string): Promise<ModeratedShare[]> {
    const { db } = await requireCapability(uid, 'moderate_public_links')
    const result = await getDocs(query(
      collection(db, 'shares'),
      where('active', '==', true),
      orderBy('createdAt', 'desc'),
      limit(50),
    ))
    return result.docs.map((entry) => {
      const value = entry.data()
      if (typeof value.ownerId !== 'string'
        || typeof value.title !== 'string'
        || !(value.createdAt instanceof Timestamp)
        || !(value.expiresAt instanceof Timestamp)) {
        throw new Error('O Firebase retornou um link compartilhado inválido.')
      }
      return {
        id: entry.id,
        ownerId: value.ownerId,
        title: value.title,
        createdAt: value.createdAt.toDate(),
        expiresAt: value.expiresAt.toDate(),
      }
    })
  },

  async revokeShare(uid: string, shareId: string) {
    if (!/^[A-Za-z0-9_-]{16,40}$/.test(shareId)) throw new Error('O identificador do link não é válido.')
    const { db } = await requireCapability(uid, 'moderate_public_links')
    await updateDoc(doc(db, 'shares', shareId), { active: false })
  },

  async listPriceEntries(uid: string): Promise<AdminPriceEntry[]> {
    const { db } = await requireCapability(uid, 'manage_catalog_prices')
    const result = await getDocs(query(
      collection(db, 'adminPriceEntries'),
      orderBy('observedAt', 'desc'),
      limit(50),
    ))
    return result.docs.map((entry) => priceEntryFromDocument(entry.id, entry.data()))
  },

  async addPriceEntry(
    uid: string,
    input: Omit<AdminPriceEntry, 'id' | 'updatedBy'>,
  ) {
    const { db } = await requireCapability(uid, 'manage_catalog_prices')
    if (!input.cardId.trim() || input.cardId.length > 300
      || !input.cardName.trim() || input.cardName.length > 200
      || !Number.isFinite(input.amount) || input.amount <= 0
      || !isPriceCurrency(input.currency)
      || !input.source.trim() || input.source.length > 120
      || !Number.isFinite(input.observedAt.getTime())) {
      throw new Error('Preencha carta, preço, moeda, fonte e data válidos.')
    }
    await addDoc(collection(db, 'adminPriceEntries'), {
      cardId: input.cardId.trim(),
      cardName: input.cardName.trim(),
      amount: input.amount,
      currency: input.currency,
      source: input.source.trim(),
      observedAt: Timestamp.fromDate(input.observedAt),
      updatedBy: uid,
    })
  },
}
