import { useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IonButton,
  IonContent,
  IonHeader,
  IonInfiniteScroll,
  IonInfiniteScrollContent,
  IonPage,
  IonProgressBar,
  IonSelect,
  IonSelectOption,
  IonSearchbar,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import { cardCatalogService } from '../services/api/cardCatalogService'
import { catalogLanguages } from '../interfaces/catalogLanguage'
import { useAppStore } from '../store/appStore'

const pageSize = 24

export function CatalogPage() {
  const [query, setQuery] = useState('')
  const [syncProgress, setSyncProgress] = useState<{ saved: number; total: number } | null>(null)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const catalogLanguage = useAppStore((state) => state.catalogLanguage)
  const setCatalogLanguage = useAppStore((state) => state.setCatalogLanguage)
  const countQuery = useQuery({
    queryKey: ['cards', 'local-count', catalogLanguage],
    queryFn: () => cardCatalogService.countLocalCards(catalogLanguage),
  })

  const searchQuery = useInfiniteQuery({
    queryKey: ['cards', 'catalog', catalogLanguage, query],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => cardCatalogService.search(query, pageParam, pageSize, catalogLanguage),
    getNextPageParam: (lastPage) => {
      if (lastPage.totalCount === undefined || lastPage.page * lastPage.pageSize >= lastPage.totalCount) return undefined
      return lastPage.page + 1
    },
  })

  const syncMutation = useMutation({
    mutationFn: () => cardCatalogService.syncCompleteCatalog(catalogLanguage, (saved, total) => setSyncProgress({ saved, total })),
    onSuccess: async () => {
      setSyncProgress(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['cards', 'catalog', catalogLanguage] }),
        queryClient.invalidateQueries({ queryKey: ['cards', 'local-count', catalogLanguage] }),
      ])
    },
    onError: () => setSyncProgress(null),
  })

  const cards = searchQuery.data?.pages.flatMap((page) => page.cards) ?? []
  const totalCount = searchQuery.data?.pages[0]?.totalCount

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Catalogo</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        <IonSearchbar
          debounce={400}
          placeholder="Nome, numero ou codigo da colecao"
          value={query}
          onIonInput={(event) => setQuery(String(event.detail.value ?? ''))}
        />
        <IonSelect
          className="catalog-language-select"
          label="Idioma das cartas"
          interface="popover"
          value={catalogLanguage}
          onIonChange={(event) => {
            const language = event.detail.value
            if (catalogLanguages.some((entry) => entry.code === language)) setCatalogLanguage(language)
          }}
        >
          {catalogLanguages.map((language) => (
            <IonSelectOption key={language.code} value={language.code}>{language.name}</IonSelectOption>
          ))}
        </IonSelect>
        <section className="catalog-sync-panel">
          <div>
            <strong>Catalogo TCGdex · {catalogLanguages.find((language) => language.code === catalogLanguage)?.name}</strong>
            <span>
              {countQuery.data
                ? `${countQuery.data.toLocaleString('pt-BR')} cartas salvas neste dispositivo`
                : 'Sincronize os registros resumidos para pesquisar offline'}
            </span>
          </div>
          <IonButton
            size="small"
            disabled={syncMutation.isPending}
            onClick={() => syncMutation.mutate()}
          >
            {syncMutation.isPending ? 'Sincronizando...' : countQuery.data ? 'Atualizar' : 'Baixar tudo'}
          </IonButton>
          {syncProgress && (
            <div className="sync-progress">
              <IonProgressBar value={syncProgress.total ? syncProgress.saved / syncProgress.total : 0} />
              <span>{syncProgress.saved.toLocaleString('pt-BR')} / {syncProgress.total.toLocaleString('pt-BR')}</span>
            </div>
          )}
          {syncMutation.isError && <p className="form-error">{syncMutation.error.message}</p>}
        </section>

        {searchQuery.isLoading ? (
          <div className="loading-state"><IonSpinner name="crescent" /><span>Consultando catalogo...</span></div>
        ) : searchQuery.isError ? (
          <div className="empty-state error-state">
            <h2>Nao foi possivel consultar a fonte</h2>
            <p>{searchQuery.error instanceof Error ? searchQuery.error.message : 'Erro desconhecido'}</p>
          </div>
        ) : (
          <>
            <div className="catalog-summary">
              <span>{totalCount?.toLocaleString('pt-BR') ?? cards.length} cartas{totalCount ? ' encontradas' : ''}</span>
              <span>Fonte: {searchQuery.data?.pages[0]?.source === 'tcgdex' ? 'TCGdex' : 'Pokemon TCG API'}</span>
            </div>
            {cards.length === 0 ? (
              <div className="empty-state">
                <h2>Nenhuma carta encontrada</h2>
                <p>Tente pesquisar pelo nome em ingles ou brasileiro.</p>
              </div>
            ) : (
              <div className="card-grid">
                {cards.map((card) => (
                  <article
                    className="catalog-card"
                    key={`${card.source}-${card.language}-${card.id}`}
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
                  </article>
                ))}
              </div>
            )}
            <IonInfiniteScroll
              disabled={!searchQuery.hasNextPage || searchQuery.isFetchingNextPage}
              onIonInfinite={(event) => {
                void searchQuery.fetchNextPage().finally(() => event.target.complete())
              }}
            >
              <IonInfiniteScrollContent loadingSpinner="crescent" loadingText="Carregando mais cartas..." />
            </IonInfiniteScroll>
          </>
        )}
      </IonContent>
    </IonPage>
  )
}
