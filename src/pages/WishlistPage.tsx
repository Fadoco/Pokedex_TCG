import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IonButton,
  IonContent,
  IonHeader,
  IonLabel,
  IonPage,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import type { CatalogCard } from '../interfaces/card'
import type { FavoriteCard } from '../interfaces/favorite'
import { catalogLanguages, isCatalogLanguage } from '../interfaces/catalogLanguage'
import { cardCatalogService } from '../services/api/cardCatalogService'
import { collectionService } from '../services/collectionService'
import { filterWishlistNotInCollection, wishlistService } from '../services/wishlistService'

type WishlistView = 'checklist' | 'saved'

function setKey(source: string, language: string, id: string) {
  return `${source}:${language}:${id}`
}

function SavedCardRow({
  card,
  actionLabel,
  onAction,
  onOpen,
}: {
  card: FavoriteCard
  actionLabel: string
  onAction: () => void
  onOpen: () => void
}) {
  return (
    <article className="favorite-card">
      <button type="button" className="favorite-card-main" onClick={onOpen}>
        <CardArtwork
          source={card.source}
          cardId={card.cardId}
          language={card.language}
          fallbackUrl={card.imageSmall}
          alt={card.name}
          placeholderClassName="favorite-card-placeholder"
        />
        <span>
          <strong>{card.name}</strong>
          <small>{card.setName ?? 'Coleção não informada'} · {card.localNumber} · {card.language.toUpperCase()}</small>
        </span>
      </button>
      <IonButton
        size="small"
        fill="outline"
        aria-label={actionLabel === 'Quero'
          ? `Adicionar ${card.name} à lista de desejos`
          : `Remover ${card.name} da lista de desejos`}
        aria-pressed={actionLabel !== 'Quero'}
        onClick={onAction}
      >
        {actionLabel}
      </IonButton>
    </article>
  )
}

export function WishlistPage() {
  const [view, setView] = useState<WishlistView>('checklist')
  const [language, setLanguage] = useState<string>('all')
  const [selectedSetKey, setSelectedSetKey] = useState('')
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const setsQuery = useQuery({
    queryKey: ['catalog-set-summaries'],
    queryFn: () => cardCatalogService.listCatalogSets('all'),
    staleTime: 12 * 60 * 60 * 1000,
  })
  const collectionQuery = useQuery({
    queryKey: ['user-collection'],
    queryFn: () => collectionService.list(),
  })
  const wishlistQuery = useQuery({
    queryKey: ['wishlist'],
    queryFn: () => wishlistService.list(),
  })
  const availableSets = useMemo(
    () => (setsQuery.data ?? []).filter((set) => language === 'all' || set.language === language),
    [language, setsQuery.data],
  )
  const selectedSet = availableSets.find((set) => (
    setKey(set.source, set.language, set.setId) === selectedSetKey
  )) ?? availableSets[0]
  const cardsQuery = useQuery({
    queryKey: ['catalog-set-cards', selectedSet?.source, selectedSet?.setId, selectedSet?.language],
    queryFn: () => {
      if (!selectedSet) throw new Error('Selecione uma expansão disponível no catálogo local')
      if (!isCatalogLanguage(selectedSet.language)) {
        throw new Error('O catálogo contém um idioma incompatível com o checklist')
      }
      return cardCatalogService.listCardsInSet(selectedSet.source, selectedSet.setId, selectedSet.language)
    },
    enabled: view === 'checklist' && Boolean(selectedSet),
    staleTime: 12 * 60 * 60 * 1000,
  })
  const addManyMutation = useMutation({
    mutationFn: async (cards: CatalogCard[]) => wishlistService.addMany(cards),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['wishlist'] }),
  })
  const removeMutation = useMutation({
    mutationFn: async (key: string) => wishlistService.remove(key),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['wishlist'] }),
  })
  const ownedKeys = new Set((collectionQuery.data ?? []).map((item) => item.key))
  const missingCards = (cardsQuery.data ?? []).filter((card) => (
    !ownedKeys.has(collectionService.getKey(card.source, card.id, card.language))
  ))
  const wishlistKeys = new Set((wishlistQuery.data ?? []).map((entry) => entry.key))
  const wishlistCards = filterWishlistNotInCollection(wishlistQuery.data ?? [], ownedKeys)
  const totalInSelectedSet = cardsQuery.data?.length ?? selectedSet?.totalCards ?? 0
  const ownedCount = Math.max(0, totalInSelectedSet - missingCards.length)
  const completion = totalInSelectedSet
    ? Math.round((ownedCount / totalInSelectedSet) * 100)
    : 0

  const openCard = (card: Pick<FavoriteCard, 'source' | 'cardId' | 'language'>) => {
    navigate(`/catalog/${card.source}/${encodeURIComponent(card.cardId)}?lang=${card.language}`)
  }

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Lista de desejos</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        <header className="discover-heading">
          <span className="eyebrow">CHECKLIST DO COLECIONADOR</span>
          <h1>Faltantes por expansão</h1>
          <p>Salve aqui cartas que deseja ter e ainda não adicionou à coleção. O checklist compara sua coleção com as cartas já baixadas neste dispositivo.</p>
          <IonButton fill="outline" onClick={() => navigate('/favorites')}>Abrir favoritos</IonButton>
        </header>

        <IonSegment
          className="wishlist-view-segment"
          value={view}
          aria-label="Exibir checklist ou cartas desejadas"
          onIonChange={(event) => setView(event.detail.value as WishlistView)}
        >
          <IonSegmentButton value="checklist"><IonLabel>Checklist</IonLabel></IonSegmentButton>
          <IonSegmentButton value="saved"><IonLabel>Desejos ({wishlistCards.length})</IonLabel></IonSegmentButton>
        </IonSegment>
        {addManyMutation.isError && <p className="form-error" role="alert">{addManyMutation.error.message}</p>}
        {removeMutation.isError && <p className="form-error" role="alert">{removeMutation.error.message}</p>}
        {addManyMutation.isSuccess && <p className="success-note" role="status">Lista de desejos atualizada.</p>}

        {view === 'checklist' ? (
          <>
            <div className="wishlist-filters">
              <IonSelect label="Idioma" value={language} interface="popover" onIonChange={(event) => setLanguage(String(event.detail.value))}>
                <IonSelectOption value="all">Todos os idiomas</IonSelectOption>
                {catalogLanguages.map(({ code, name }) => (
                  <IonSelectOption key={code} value={code}>{name}</IonSelectOption>
                ))}
              </IonSelect>
              <IonSelect
                label="Expansão"
                value={selectedSet ? setKey(selectedSet.source, selectedSet.language, selectedSet.setId) : ''}
                interface="popover"
                onIonChange={(event) => setSelectedSetKey(String(event.detail.value))}
              >
                {availableSets.map((set) => (
                  <IonSelectOption
                    key={setKey(set.source, set.language, set.setId)}
                    value={setKey(set.source, set.language, set.setId)}
                  >
                    {set.setName} · {set.language.toUpperCase()}
                  </IonSelectOption>
                ))}
              </IonSelect>
            </div>
            {setsQuery.isError && <p className="form-error" role="alert">{setsQuery.error.message}</p>}
            {(setsQuery.isLoading || collectionQuery.isLoading) ? (
              <div className="loading-state"><IonSpinner name="crescent" /><span>Lendo o catálogo local...</span></div>
            ) : collectionQuery.isError ? (
              <p className="form-error" role="alert">{collectionQuery.error.message}</p>
            ) : !setsQuery.data?.length ? (
              <div className="empty-state">
                <h2>Nenhuma expansão baixada</h2>
                <p>Baixe um idioma do catálogo em Configurações para montar o checklist offline.</p>
                <IonButton onClick={() => navigate('/settings')}>Abrir configurações</IonButton>
              </div>
            ) : (
              <>
                {selectedSet && cardsQuery.isSuccess && (
                  <section className="wishlist-progress">
                    <div>
                      <strong>{selectedSet.setName}</strong>
                      <span>{ownedCount}/{totalInSelectedSet} cartas · {completion}% completas · {missingCards.length} faltantes</span>
                    </div>
                    <progress value={completion} max="100" aria-label={`${completion}% da expansão completa`} />
                  </section>
                )}
                {cardsQuery.isLoading ? (
                  <div className="loading-state"><IonSpinner name="crescent" /><span>Montando checklist...</span></div>
                ) : cardsQuery.isError ? (
                  <p className="form-error" role="alert">{cardsQuery.error.message}</p>
                ) : missingCards.length === 0 ? (
                  <div className="empty-state"><h2>Expansão completa</h2><p>Você já registrou todas as cartas desta expansão baixada.</p></div>
                ) : (
                  <section className="wishlist-card-list">
                    <div className="profile-section-heading">
                      <div><span className="eyebrow">CARTAS NÃO REGISTRADAS</span><h2>{missingCards.length} faltantes</h2></div>
                      <IonButton
                        size="small"
                        fill="outline"
                        disabled={addManyMutation.isPending}
                        onClick={() => addManyMutation.mutate(missingCards)}
                      >
                        Adicionar faltantes à lista
                      </IonButton>
                    </div>
                    {missingCards.map((card) => {
                      const key = collectionService.getKey(card.source, card.id, card.language)
                      return (
                        <SavedCardRow
                          key={key}
                          card={{
                            key,
                            cardId: card.id,
                            source: card.source,
                            language: card.language,
                            name: card.name,
                            localNumber: card.localNumber,
                            setName: card.setName,
                            imageSmall: card.imageSmall,
                            addedAt: '',
                          }}
                          actionLabel={wishlistKeys.has(key) ? 'Remover' : 'Quero'}
                          onAction={() => wishlistKeys.has(key)
                            ? removeMutation.mutate(key)
                            : addManyMutation.mutate([card])}
                          onOpen={() => openCard({ source: card.source, cardId: card.id, language: card.language })}
                        />
                      )
                    })}
                  </section>
                )}
              </>
            )}
            {wishlistQuery.isError && <p className="form-error" role="alert">{wishlistQuery.error.message}</p>}
          </>
        ) : (
          wishlistQuery.isError ? (
            <p className="form-error" role="alert">{wishlistQuery.error.message}</p>
          ) : wishlistQuery.isLoading ? (
            <div className="loading-state"><IonSpinner name="crescent" /><span>Carregando a lista...</span></div>
          ) : collectionQuery.isLoading ? (
            <div className="loading-state"><IonSpinner name="crescent" /><span>Conferindo sua coleção...</span></div>
          ) : collectionQuery.isError ? (
            <p className="form-error" role="alert">{collectionQuery.error.message}</p>
          ) : wishlistCards.length ? (
            <section className="wishlist-card-list">
              {wishlistCards.map((card) => (
                <SavedCardRow
                  key={card.key}
                  card={card}
                  actionLabel="Remover"
                  onAction={() => removeMutation.mutate(card.key)}
                  onOpen={() => openCard(card)}
                />
              ))}
            </section>
          ) : wishlistQuery.data?.length ? (
            <div className="empty-state">
              <h2>Todas as cartas desejadas já estão na coleção</h2>
              <p>Adicione outras cartas pelo checklist ou pelo catálogo; esta lista mostra somente o que ainda falta.</p>
              <IonButton onClick={() => setView('checklist')}>Ver checklist</IonButton>
              <IonButton fill="outline" onClick={() => navigate('/collection')}>Abrir coleção</IonButton>
            </div>
          ) : (
            <div className="empty-state">
              <h2>Sua lista está vazia</h2>
              <p>Ela serve para guardar cartas que você quer ter e ainda não adicionou à sua coleção. Adicione pelo checklist ou nos detalhes de uma carta.</p>
              <IonButton onClick={() => navigate('/catalog')}>Explorar catálogo</IonButton>
            </div>
          )
        )}
      </IonContent>
    </IonPage>
  )
}
