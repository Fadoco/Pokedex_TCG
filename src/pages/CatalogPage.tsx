import { useMemo, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonPage,
  IonProgressBar,
  IonSearchbar,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/react'
import { Virtuoso } from 'react-virtuoso'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import type { CatalogCard } from '../interfaces/card'
import { cardCatalogService } from '../services/api/cardCatalogService'
import { favoritesService } from '../services/favoritesService'
import { catalogLanguages, catalogLanguagesInPreferenceOrder, type CatalogLanguage } from '../interfaces/catalogLanguage'
import { useIonContentScrollParent } from '../hooks/useIonContentScrollParent'
import { useResponsiveGridColumns } from '../hooks/useResponsiveGridColumns'
import { useAppStore } from '../store/appStore'
import { heart, heartOutline } from 'ionicons/icons'

const pageSize = 24

interface CatalogLanguageSectionProps {
  language: CatalogLanguage
  query: string
  columns: number
  expanded: boolean
  scrollElement: HTMLElement
  favoriteKeys: ReadonlySet<string>
  favoritePending: boolean
  onToggleFavorite: (card: CatalogCard) => void
  onToggle: () => void
}

function CatalogLanguageSection({
  language,
  query,
  columns,
  expanded,
  scrollElement,
  favoriteKeys,
  favoritePending,
  onToggleFavorite,
  onToggle,
}: CatalogLanguageSectionProps) {
  const navigate = useNavigate()
  const searchQuery = useInfiniteQuery({
    queryKey: ['cards', 'catalog', language, query],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => cardCatalogService.search(query, pageParam, pageSize, language),
    getNextPageParam: (lastPage) => {
      if (lastPage.totalCount === undefined || lastPage.page * lastPage.pageSize >= lastPage.totalCount) return undefined
      return lastPage.page + 1
    },
    enabled: expanded,
  })
  const cards = useMemo(() => searchQuery.data?.pages.flatMap((page) => page.cards) ?? [], [searchQuery.data])
  const rows = useMemo(() => {
    const result: Array<{ key: string; cards: CatalogCard[] }> = []
    for (let index = 0; index < cards.length; index += columns) {
      const rowCards = cards.slice(index, index + columns)
      result.push({
        key: `${language}:${rowCards[0].source}:${rowCards[0].id}:${rowCards[rowCards.length - 1].id}`,
        cards: rowCards,
      })
    }
    return result
  }, [cards, columns, language])
  const totalCount = searchQuery.data?.pages[0]?.totalCount
  const languageName = catalogLanguages.find((entry) => entry.code === language)?.name ?? language.toUpperCase()

  return (
    <section className="catalog-language-section">
      <button
        className={`catalog-language-toggle${expanded ? ' is-expanded' : ''}`}
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <span className="catalog-language-name">{languageName}</span>
        <span className="catalog-language-count">
          {totalCount === undefined ? 'Abrir seção' : `${totalCount.toLocaleString('pt-BR')} resultados`}
        </span>
      </button>
      {expanded && (
        <div className="catalog-language-content">
          {searchQuery.isLoading ? (
            <div className="card-grid skeleton-card-grid" aria-label={`Carregando cartas em ${languageName}`} aria-busy="true">
              {Array.from({ length: 8 }, (_, index) => (
                <div className="skeleton-card" key={index}>
                  <div className="skeleton-card-art" />
                  <div className="skeleton-card-line" />
                  <div className="skeleton-card-line short" />
                </div>
              ))}
            </div>
          ) : searchQuery.isError ? (
            <div className="empty-state error-state">
              <h2>Não foi possível consultar {languageName}</h2>
              <p>{searchQuery.error instanceof Error ? searchQuery.error.message : 'Erro desconhecido'}</p>
            </div>
          ) : cards.length === 0 ? (
            <div className="empty-state">
              <h2>Nenhuma carta encontrada</h2>
              <p>Não há resultados neste idioma. Se estiver offline, baixe o catálogo para consultá-lo.</p>
            </div>
          ) : (
            <>
              <div className="catalog-summary">
                <span>
                  {(totalCount ?? cards.length).toLocaleString('pt-BR')} {(totalCount ?? cards.length) === 1 ? 'carta encontrada' : 'cartas encontradas'}
                </span>
                <span>Fonte: {searchQuery.data?.pages[0]?.source === 'tcgdex' ? 'TCGdex' : 'Pokemon TCG API'}</span>
              </div>
              <Virtuoso
                data={rows}
                customScrollParent={scrollElement}
                computeItemKey={(_, row) => row.key}
                increaseViewportBy={300}
                endReached={() => {
                  if (searchQuery.hasNextPage && !searchQuery.isFetchingNextPage) {
                    void searchQuery.fetchNextPage()
                  }
                }}
                itemContent={(_, row) => (
                  <div className="card-grid catalog-virtual-row">
                    {row.cards.map((card) => (
                      <article className="catalog-card" key={`${card.source}:${card.language}:${card.id}`}>
                        <button
                          type="button"
                          className="catalog-card-open"
                          onClick={() => navigate(`/catalog/${card.source}/${encodeURIComponent(card.id)}?lang=${card.language}`)}
                          aria-label={`Abrir detalhes de ${card.name}`}
                        >
                          <CardArtwork
                            source={card.source}
                            cardId={card.id}
                            language={card.language}
                            fallbackUrl={card.imageSmall}
                            alt={card.name}
                            placeholderClassName="card-image-placeholder"
                          />
                          <div className="catalog-card-copy">
                            <strong>{card.name}</strong>
                            <span>{card.localNumber}{card.rarity ? ` · ${card.rarity}` : ''}</span>
                            {card.types.length > 0 && (
                              <div className="type-row">
                                {card.types.map((type) => <span className="type-chip" key={type}>{type}</span>)}
                              </div>
                            )}
                          </div>
                        </button>
                        <button
                          type="button"
                          className="catalog-favorite-button"
                          aria-label={favoriteKeys.has(`${card.source}:${card.language}:${card.id}`)
                            ? `Remover ${card.name} dos favoritos`
                            : `Adicionar ${card.name} aos favoritos`}
                          aria-pressed={favoriteKeys.has(`${card.source}:${card.language}:${card.id}`)}
                          disabled={favoritePending}
                          onClick={() => onToggleFavorite(card)}
                        >
                          <IonIcon
                            icon={favoriteKeys.has(`${card.source}:${card.language}:${card.id}`) ? heart : heartOutline}
                            aria-hidden="true"
                          />
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              />
              {searchQuery.isFetchingNextPage && (
                <div className="loading-state" role="status">
                  <IonSpinner name="crescent" /><span>Carregando mais cartas...</span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  )
}

interface CatalogLanguageSectionsProps {
  query: string
  preferredLanguage: CatalogLanguage
  columns: number
  scrollElement: HTMLElement
  favoriteKeys: ReadonlySet<string>
  favoritePending: boolean
  onToggleFavorite: (card: CatalogCard) => void
}

function CatalogLanguageSections({
  query,
  preferredLanguage,
  columns,
  scrollElement,
  favoriteKeys,
  favoritePending,
  onToggleFavorite,
}: CatalogLanguageSectionsProps) {
  const [expandedLanguage, setExpandedLanguage] = useState<CatalogLanguage | null>(preferredLanguage)

  return (
    <div className="catalog-language-sections">
      {catalogLanguagesInPreferenceOrder(preferredLanguage).map(({ code }) => (
        <CatalogLanguageSection
          key={code}
          language={code}
          query={query}
          columns={columns}
          expanded={expandedLanguage === code}
          scrollElement={scrollElement}
          favoriteKeys={favoriteKeys}
          favoritePending={favoritePending}
          onToggleFavorite={onToggleFavorite}
          onToggle={() => setExpandedLanguage((current) => current === code ? null : code)}
        />
      ))}
    </div>
  )
}

export function CatalogPage() {
  const [query, setQuery] = useState('')
  const catalogLanguage = useAppStore((state) => state.catalogLanguage)
  const { contentRef, scrollElement, scrollError } = useIonContentScrollParent()
  const columns = useResponsiveGridColumns('catalog')
  const [syncProgress, setSyncProgress] = useState<{
    language: string
    index: number
    processed: number
    total: number
  } | null>(null)
  const queryClient = useQueryClient()
  const favoritesQuery = useQuery({
    queryKey: ['favorites'],
    queryFn: () => favoritesService.list(),
  })
  const favoriteMutation = useMutation({
    mutationFn: async (card: CatalogCard) => favoritesService.toggle(card),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['favorites'] }),
  })

  const countQuery = useQuery({
    queryKey: ['cards', 'local-count', 'all'],
    queryFn: () => cardCatalogService.countLocalCards('all'),
  })
  const updatesQuery = useQuery({
    queryKey: ['cards', 'catalog-updates'],
    queryFn: () => cardCatalogService.hasCatalogUpdates(),
    staleTime: 6 * 60 * 60 * 1000,
    refetchInterval: 6 * 60 * 60 * 1000,
    refetchIntervalInBackground: false,
    retry: false,
  })

  const syncMutation = useMutation({
    mutationFn: () => cardCatalogService.syncAllCatalogs((language, index, processed, total) => {
      setSyncProgress({ language, index, processed, total })
    }),
    onSuccess: async () => {
      setSyncProgress(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['cards', 'catalog'] }),
        queryClient.invalidateQueries({ queryKey: ['cards', 'local-count', 'all'] }),
        queryClient.invalidateQueries({ queryKey: ['cards', 'catalog-updates'] }),
      ])
    },
    onError: async () => {
      setSyncProgress(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['cards', 'local-count', 'all'] }),
        queryClient.invalidateQueries({ queryKey: ['cards', 'catalog-updates'] }),
      ])
    },
  })

  const languageProgress = syncProgress
    ? catalogLanguages.find((language) => language.code === syncProgress.language)?.name ?? syncProgress.language
    : ''
  const overallProgress = syncProgress
    ? Math.min((syncProgress.index + (syncProgress.total ? syncProgress.processed / syncProgress.total : 0)) / catalogLanguages.length, 1)
    : 0
  const showSyncButton = countQuery.data === 0 || updatesQuery.data === true

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Catalogo</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding" ref={contentRef}>
        <h1 className="visually-hidden">Catálogo de cartas</h1>
        <IonSearchbar
          debounce={400}
          placeholder="Nome, numero ou codigo da colecao"
          value={query}
          onIonInput={(event) => {
            scrollElement?.scrollTo({ top: 0 })
            setQuery(String(event.detail.value ?? ''))
          }}
        />
        {favoritesQuery.isError && <p className="form-error" role="alert">{favoritesQuery.error.message}</p>}
        {favoriteMutation.isError && <p className="form-error" role="alert">{favoriteMutation.error.message}</p>}
        <section className="catalog-sync-panel">
          <div>
            <strong>Catálogo unificado · TCGdex</strong>
            <span>
              {countQuery.data
                ? `${countQuery.data.toLocaleString('pt-BR')} impressões disponíveis neste dispositivo`
                : 'Pesquise online ou baixe os idiomas para consultá-los offline'}
            </span>
          </div>
          {showSyncButton && (
            <IonButton
              size="small"
              disabled={syncMutation.isPending}
              onClick={() => syncMutation.mutate()}
            >
              {syncMutation.isPending
                ? 'Sincronizando...'
                : countQuery.data === 0 ? 'Baixar 12 idiomas' : 'Baixar novidades'}
            </IonButton>
          )}
          {countQuery.data !== 0 && updatesQuery.isSuccess && !updatesQuery.data && (
            <span className="catalog-sync-current" role="status">Catálogo atualizado</span>
          )}
          {updatesQuery.isError && (
            <div className="catalog-sync-check-error" role="status">
              <span>Não foi possível verificar se há novidades.</span>
              <IonButton fill="clear" size="small" onClick={() => void updatesQuery.refetch()}>Tentar novamente</IonButton>
            </div>
          )}
          {syncProgress && (
            <div className="sync-progress">
              <IonProgressBar value={overallProgress} />
              <span>
                {languageProgress} · {syncProgress.processed.toLocaleString('pt-BR')} / {syncProgress.total.toLocaleString('pt-BR')} verificadas
              </span>
            </div>
          )}
          {syncMutation.isError && <p className="form-error">{syncMutation.error.message}</p>}
        </section>
        <p className="source-note">
          Abra uma seção para pesquisar aquele idioma. A busca usa o catálogo local e consulta a TCGdex quando não encontra resultados baixados.
        </p>

        {!scrollElement ? (
          <div className="loading-state" role="status">
            {scrollError
              ? <span className="form-error">{scrollError}</span>
              : <><IonSpinner name="crescent" /><span>Preparando catálogo...</span></>}
          </div>
        ) : (
          <CatalogLanguageSections
            key={catalogLanguage}
            query={query}
            preferredLanguage={catalogLanguage}
            columns={columns}
            scrollElement={scrollElement}
            favoriteKeys={new Set((favoritesQuery.data ?? []).map((favorite) => favorite.key))}
            favoritePending={favoriteMutation.isPending}
            onToggleFavorite={(card) => favoriteMutation.mutate(card)}
          />
        )}
      </IonContent>
    </IonPage>
  )
}
