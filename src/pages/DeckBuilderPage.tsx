import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IonAlert,
  IonButton,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonInput,
  IonItem,
  IonLabel,
  IonModal,
  IonPage,
  IonSearchbar,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import type { DeckCardEntry, LocalDeck } from '../interfaces/deck'
import type { UserCollectionItem } from '../interfaces/collection'
import { collectionService } from '../services/collectionService'
import { deckService, deckSize } from '../services/deckService'
import { wishlistService } from '../services/wishlistService'

const emptyCollection: UserCollectionItem[] = []

export function DeckBuilderPage() {
  const [newDeckOpen, setNewDeckOpen] = useState(false)
  const [newDeckName, setNewDeckName] = useState('')
  const [selectedDeckId, setSelectedDeckId] = useState('')
  const [search, setSearch] = useState('')
  const [pendingRemoval, setPendingRemoval] = useState<LocalDeck | null>(null)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const collectionQuery = useQuery({
    queryKey: ['user-collection'],
    queryFn: () => collectionService.list(),
  })
  const wishlistQuery = useQuery({
    queryKey: ['wishlist'],
    queryFn: () => wishlistService.list(),
  })
  const decksQuery = useQuery({
    queryKey: ['local-decks'],
    queryFn: () => deckService.list(),
  })
  const createMutation = useMutation({
    mutationFn: async (name: string) => deckService.create(name),
    onSuccess: async (deck) => {
      setSelectedDeckId(deck.id)
      setNewDeckName('')
      setNewDeckOpen(false)
      await queryClient.invalidateQueries({ queryKey: ['local-decks'] })
    },
  })
  const saveMutation = useMutation({
    mutationFn: async (deck: LocalDeck) => {
      const owned = new Map((collectionQuery.data ?? []).map((item) => [item.key, item]))
      for (const entry of deck.cards) {
        if (entry.wishlistOnly) continue
        const collectionItem = owned.get(entry.key)
        if (!collectionItem || entry.quantity > collectionItem.quantity) {
          throw new Error(`${entry.card.name} excede a quantidade disponível na coleção`)
        }
      }
      return deckService.save(deck)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['local-decks'] }),
  })
  const removeMutation = useMutation({
    mutationFn: async (id: string) => deckService.remove(id),
    onSuccess: async () => {
      setSelectedDeckId('')
      setPendingRemoval(null)
      await queryClient.invalidateQueries({ queryKey: ['local-decks'] })
    },
  })

  const decks = decksQuery.data ?? []
  const activeDeck = decks.find((deck) => deck.id === selectedDeckId) ?? decks[0]
  const collection = collectionQuery.data ?? emptyCollection
  const ownedByKey = new Map(collection.map((item) => [item.key, item]))
  const wishlistCards = useMemo(() => {
    const ownedKeys = new Set(collection.map((item) => item.key))
    return (wishlistQuery.data ?? [])
      .filter((item) => !ownedKeys.has(item.key))
      .map((item): UserCollectionItem => ({
        key: item.key,
        cardId: item.cardId,
        source: item.source,
        language: item.language,
        name: item.name,
        imageSmall: item.imageSmall,
        setName: item.setName,
        cardNumber: item.localNumber,
        quantity: 1,
        condition: 'Near Mint',
        finish: 'Normal',
        updatedAt: item.addedAt,
      }))
  }, [collection, wishlistQuery.data])
  const deckCount = activeDeck?.cards.reduce((sum, entry) => sum + entry.quantity, 0) ?? 0
  const deckKeys = new Set(activeDeck?.cards.map((entry) => entry.key) ?? [])
  const availableCards = useMemo(() => [
    ...collection.map((item) => ({ item, wishlistOnly: false })),
    ...wishlistCards.map((item) => ({ item, wishlistOnly: true })),
  ].filter(({ item }) => (
    !search.trim()
    || [item.name, item.setName, item.cardNumber, item.rarity]
      .some((value) => value?.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
  )), [collection, search, wishlistCards])

  const saveCards = (cards: DeckCardEntry[]) => {
    if (!activeDeck) return
    saveMutation.mutate({ ...activeDeck, cards })
  }

  const toggleCard = (item: UserCollectionItem, checked: boolean) => {
    if (!activeDeck) return
    if (!checked) {
      saveCards(activeDeck.cards.filter((entry) => entry.key !== item.key))
      return
    }
    if (deckCount >= deckSize) return
    saveCards([...activeDeck.cards, {
      key: item.key,
      card: item,
      quantity: 1,
      wishlistOnly: !ownedByKey.has(item.key),
    }])
  }

  const setCardQuantity = (entry: DeckCardEntry, quantity: number) => {
    if (!activeDeck || !Number.isInteger(quantity) || quantity < 1) return
    const otherCards = activeDeck.cards.reduce((sum, card) => (
      sum + (card.key === entry.key ? 0 : card.quantity)
    ), 0)
    if (otherCards + quantity > deckSize) return
    const owned = ownedByKey.get(entry.key)
    if (!entry.wishlistOnly && (!owned || quantity > owned.quantity)) return
    saveCards(activeDeck.cards.map((card) => card.key === entry.key
      ? { ...card, quantity }
      : card))
  }

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>Construtor de decks</IonTitle>
          <IonButton slot="end" fill="clear" onClick={() => navigate('/collection')}>Coleção</IonButton>
        </IonToolbar>
      </IonHeader>
      <IonContent className="ion-padding">
        <section className="deck-builder-intro">
          <div>
            <span className="eyebrow">FERRAMENTA LOCAL</span>
            <h1>Planeje um deck</h1>
            <p>Use cartas da coleção ou planeje com itens da lista de desejos. O limite é 60; o rascunho não valida regras de torneio nem legalidade.</p>
          </div>
          <IonButton onClick={() => setNewDeckOpen(true)}>Criar deck</IonButton>
        </section>

        {decksQuery.isLoading || collectionQuery.isLoading || wishlistQuery.isLoading ? (
          <div className="loading-state"><IonSpinner name="crescent" /><span>Carregando seus decks e coleção...</span></div>
        ) : decksQuery.isError || collectionQuery.isError || wishlistQuery.isError ? (
          <div className="empty-state error-state">
            <h2>Não foi possível abrir o construtor</h2>
            <p>{decksQuery.error?.message ?? collectionQuery.error?.message ?? wishlistQuery.error?.message}</p>
          </div>
        ) : (
          <>
            {decks.length > 0 && (
              <div className="deck-toolbar">
                <IonSelect
                  label="Deck"
                  interface="popover"
                  value={activeDeck?.id}
                  onIonChange={(event) => setSelectedDeckId(String(event.detail.value))}
                >
                  {decks.map((deck) => <IonSelectOption key={deck.id} value={deck.id}>{deck.name}</IonSelectOption>)}
                </IonSelect>
                {activeDeck && (
                  <IonButton fill="clear" color="danger" onClick={() => setPendingRemoval(activeDeck)}>Excluir deck</IonButton>
                )}
              </div>
            )}
            {!activeDeck ? (
              <div className="empty-state">
                <h2>Nenhum deck criado</h2>
                <p>Crie um rascunho para selecionar cartas da sua coleção.</p>
              </div>
            ) : (
              <>
                <section className="deck-count-card">
                  <div>
                    <strong>{deckCount}/{deckSize}</strong>
                    <span>{deckCount === deckSize ? 'Tamanho de deck atingido; legalidade não verificada.' : `${deckSize - deckCount} carta(s) para completar o tamanho.`}</span>
                  </div>
                  <progress value={deckCount} max={deckSize} aria-label={`${deckCount} de ${deckSize} cartas no deck`} />
                </section>
                <IonSearchbar
                  value={search}
                  debounce={200}
                  placeholder="Filtrar cartas da coleção"
                  onIonInput={(event) => setSearch(String(event.detail.value ?? ''))}
                />
                <h2 className="deck-section-title">Cartas disponíveis</h2>
                {availableCards.length ? (
                  <div className="deck-card-list">
                    {availableCards.map(({ item, wishlistOnly }) => (
                      <article className="deck-card-option" key={item.key}>
                        <CardArtwork
                          source={item.source}
                          cardId={item.cardId}
                          language={item.language}
                          fallbackUrl={item.imageSmall}
                          alt={item.name}
                          imageClassName="deck-card-art"
                          placeholderClassName="deck-card-art-placeholder"
                        />
                        <div>
                          <strong>{item.name}</strong>
                          <span>{item.setName ?? 'Expansão não informada'} · {item.cardNumber}</span>
                          <span>
                            {item.language?.toUpperCase() ?? 'EN'} · {wishlistOnly
                              ? 'Lista de desejos · planejamento'
                              : `${item.quantity} disponível(is)`}
                          </span>
                        </div>
                        <IonCheckbox
                          checked={deckKeys.has(item.key)}
                          disabled={!deckKeys.has(item.key) && deckCount >= deckSize}
                          aria-label={`${deckKeys.has(item.key) ? 'Remover' : 'Adicionar'} ${item.name} ${deckKeys.has(item.key) ? 'do' : 'ao'} deck`}
                          onIonChange={(event) => toggleCard(item, event.detail.checked)}
                        />
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state">
                    <h2>Nenhuma carta encontrada</h2>
                    <p>Adicione cartas à coleção para usá-las neste construtor.</p>
                    <IonButton fill="outline" onClick={() => navigate('/catalog')}>Abrir catálogo</IonButton>
                  </div>
                )}

                {activeDeck.cards.length > 0 && (
                  <>
                    <h2 className="deck-section-title">No deck</h2>
                    <div className="deck-card-list">
                      {activeDeck.cards.map((entry) => {
                        const currentOwned = ownedByKey.get(entry.key)
                        return (
                          <article className="deck-card-option" key={entry.key}>
                            <CardArtwork
                              source={entry.card.source}
                              cardId={entry.card.cardId}
                              language={entry.card.language}
                              fallbackUrl={entry.card.imageSmall}
                              alt={entry.card.name}
                              imageClassName="deck-card-art"
                              placeholderClassName="deck-card-art-placeholder"
                            />
                            <div>
                              <strong>{entry.card.name}</strong>
                              <span>{entry.card.setName ?? 'Expansão não informada'} · {entry.card.cardNumber}</span>
                              <span>
                                {entry.wishlistOnly
                                  ? 'Planejamento da lista de desejos'
                                  : currentOwned ? `${currentOwned.quantity} disponível(is)` : 'Não está mais na coleção'}
                              </span>
                            </div>
                            <IonInput
                              className="deck-quantity-input"
                              aria-label={`Quantidade de ${entry.card.name} no deck`}
                              type="number"
                              min="1"
                              max={entry.wishlistOnly
                                ? deckSize - (deckCount - entry.quantity)
                                : currentOwned?.quantity ?? 0}
                              value={entry.quantity}
                              onIonChange={(event) => setCardQuantity(entry, Number(event.detail.value))}
                            />
                            <IonButton
                              size="small"
                              fill="clear"
                              color="danger"
                              onClick={() => saveCards(activeDeck.cards.filter((card) => card.key !== entry.key))}
                            >
                              Remover
                            </IonButton>
                          </article>
                        )
                      })}
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
        {saveMutation.isError && <p className="form-error" role="alert">{saveMutation.error.message}</p>}
        {createMutation.isError && <p className="form-error" role="alert">{createMutation.error.message}</p>}
        {removeMutation.isError && <p className="form-error" role="alert">{removeMutation.error.message}</p>}
      </IonContent>

      <IonModal isOpen={newDeckOpen} onDidDismiss={() => setNewDeckOpen(false)}>
        <IonHeader>
          <IonToolbar>
            <IonTitle>Novo deck</IonTitle>
            <IonButton slot="end" fill="clear" onClick={() => setNewDeckOpen(false)}>Fechar</IonButton>
          </IonToolbar>
        </IonHeader>
        <IonContent className="ion-padding">
          <IonItem>
            <IonLabel position="stacked">Nome do deck</IonLabel>
            <IonInput
              value={newDeckName}
              maxlength={80}
              onIonInput={(event) => setNewDeckName(String(event.detail.value ?? ''))}
            />
          </IonItem>
          <IonButton
            expand="block"
            className="ion-margin-top"
            disabled={createMutation.isPending || !newDeckName.trim()}
            onClick={() => createMutation.mutate(newDeckName)}
          >
            {createMutation.isPending ? 'Criando...' : 'Criar'}
          </IonButton>
        </IonContent>
      </IonModal>
      <IonAlert
        isOpen={pendingRemoval !== null}
        header="Excluir deck?"
        message={pendingRemoval ? `O rascunho “${pendingRemoval.name}” será removido deste aparelho.` : ''}
        buttons={[
          { text: 'Cancelar', role: 'cancel', handler: () => setPendingRemoval(null) },
          {
            text: 'Excluir',
            role: 'destructive',
            handler: () => {
              if (pendingRemoval) removeMutation.mutate(pendingRemoval.id)
            },
          },
        ]}
        onDidDismiss={() => setPendingRemoval(null)}
      />
    </IonPage>
  )
}
