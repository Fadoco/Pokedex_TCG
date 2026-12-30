import { useMemo, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IonButton,
  IonContent,
  IonHeader,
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
import type { CatalogCardGroup } from '../interfaces/card'
import { cardCatalogService } from '../services/api/cardCatalogService'
import { catalogLanguages } from '../interfaces/catalogLanguage'
import { groupLocalizedPrintings } from '../services/cardGrouping'
import { useIonContentScrollParent } from '../hooks/useIonContentScrollParent'
import { useResponsiveGridColumns } from '../hooks/useResponsiveGridColumns'

const pageSize = 24

export function CatalogPage() {
  const [query, setQuery] = useState('')
  const { contentRef, scrollElement, scrollError } = useIonContentScrollParent()
  const columns = useResponsiveGridColumns('catalog')
  const [syncProgress, setSyncProgress] = useState<{
    language: string
    index: number
    processed: number
    total: number
  } | null>(null)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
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

  const searchQuery = useInfiniteQuery({
    queryKey: ['cards', 'catalog', 'all', query],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => cardCatalogService.search(query, pageParam, pageSize, 'all'),
    getNextPageParam: (lastPage) => {
      if (lastPage.totalCount === undefined || lastPage.page * lastPage.pageSize >= lastPage.totalCount) return undefined
      return lastPage.page + 1
    },
  })

  const syncMutation = useMutation({
    mutationFn: () => cardCatalogService.syncAllCatalogs((language, index, processed, total) => {
      setSyncProgress({ language, index, processed, total })
    }),
    onSuccess: async () => {
      setSyncProgress(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['cards', 'catalog', 'all'] }),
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

  const cards = useMemo(() => searchQuery.data?.pages.flatMap((page) => page.cards) ?? [], [searchQuery.data])
  const groups = useMemo(() => groupLocalizedPrintings(cards), [cards])
  const rows = useMemo(() => {
    const result: Array<{ key: string; groups: CatalogCardGroup[] }> = []
    for (let index = 0; index < groups.length; index += columns) {
      const rowGroups = groups.slice(index, index + columns)
      result.push({
        key: `${rowGroups[0].key}:${rowGroups[rowGroups.length - 1].key}`,
        groups: rowGroups,
      })
    }
    return result
  }, [columns, groups])
  const totalCount = searchQuery.data?.pages[0]?.totalCount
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
        <IonSearchbar
          debounce={400}
          placeholder="Nome, numero ou codigo da colecao"
          value={query}
          onIonInput={(event) => {
            scrollElement?.scrollTo({ top: 0 })
            setQuery(String(event.detail.value ?? ''))
          }}
        />
        <section className="catalog-sync-panel">
          <div>
            <strong>Catálogo unificado · TCGdex</strong>
            <span>
              {countQuery.data
                ? `${countQuery.data.toLocaleString('pt-BR')} impressões disponíveis neste dispositivo`
                : 'Pesquise online ou baixe os idiomas para reuni-los em uma busca'}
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
          A busca reúne idiomas já baixados. A verificação consulta apenas metadados; a lista completa de um idioma é baixada somente quando você sincroniza.
        </p>

        {searchQuery.isLoading ? (
          <div className="card-grid skeleton-card-grid" aria-label="Carregando cartas" aria-busy="true">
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
            <h2>Nao foi possivel consultar a fonte</h2>
            <p>{searchQuery.error instanceof Error ? searchQuery.error.message : 'Erro desconhecido'}</p>
          </div>
        ) : !scrollElement ? (
          <div className="loading-state" role="status">
            {scrollError
              ? <span className="form-error">{scrollError}</span>
              : <><IonSpinner name="crescent" /><span>Preparando catálogo...</span></>}
          </div>
        ) : (
          <>
            <div className="catalog-summary">
              <span>{totalCount?.toLocaleString('pt-BR') ?? cards.length} impressões{totalCount ? ' encontradas' : ''}</span>
              <span>Fonte: {searchQuery.data?.pages[0]?.source === 'tcgdex' ? 'TCGdex' : 'Pokemon TCG API'}</span>
            </div>
            {groups.length === 0 ? (
              <div className="empty-state">
                <h2>Nenhuma carta encontrada</h2>
                <p>Baixe os idiomas disponíveis para pesquisar e reunir impressões locais nesta busca.</p>
              </div>
            ) : (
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
                    {row.groups.map((group) => {
                      const card = group.primary
                      return (
                        <article
                          className="catalog-card"
                          key={group.key}
                          role="button"
                          tabIndex={0}
                          onClick={() => navigate(`/catalog/${card.source}/${encodeURIComponent(card.id)}?lang=${card.language}`)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              navigate(`/catalog/${card.source}/${encodeURIComponent(card.id)}?lang=${card.language}`)
                            }
                          }}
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
                            {group.printings.length > 1 && <span>{group.printings.length} idiomas disponíveis</span>}
                            {card.types.length > 0 && (
                              <div className="type-row">
                                {card.types.map((type) => <span className="type-chip" key={type}>{type}</span>)}
                              </div>
                            )}
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}
              />
            )}
            {searchQuery.isFetchingNextPage && (
              <div className="loading-state" role="status">
                <IonSpinner name="crescent" /><span>Carregando mais cartas...</span>
              </div>
            )}
          </>
        )}
      </IonContent>
    </IonPage>
  )
}
