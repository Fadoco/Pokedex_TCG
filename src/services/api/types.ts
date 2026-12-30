import type { CardSearchResult, CatalogCard } from '../../interfaces/card'
import type { CatalogLanguage } from '../../interfaces/catalogLanguage'

export interface CardApiAdapter {
  readonly source: CatalogCard['source']
  searchCards(query: string, page: number, pageSize: number, language?: CatalogLanguage): Promise<CardSearchResult>
  getCard(id: string, language?: CatalogLanguage): Promise<CatalogCard | null>
  listAllCards?(language?: CatalogLanguage): Promise<CatalogCard[]>
  syncCatalog?(language: CatalogLanguage, etag?: string): Promise<CatalogSyncResult>
  getCatalogRevision?(language: CatalogLanguage, etag?: string): Promise<CatalogRevision>
}

export interface CatalogSyncResult {
  cards: CatalogCard[]
  etag?: string
  contentLength?: string
  notModified: boolean
}

export interface CatalogRevision {
  etag?: string
  contentLength?: string
  notModified: boolean
}
