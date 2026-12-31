import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IonButton, IonContent, IonHeader, IonPage, IonSpinner, IonTitle, IonToolbar } from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import { favoritesService } from '../services/favoritesService'
import { cardViewOptions, type CardViewMode } from '../interfaces/cardViewMode'

const favoritesViewStorageKey = 'carddex:favorites-view'

export function FavoritesPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [viewMode, setViewMode] = useState<CardViewMode>(() => {
    const saved = localStorage.getItem(favoritesViewStorageKey)
    return cardViewOptions.some((option) => option.value === saved)
      ? saved as CardViewMode
      : 'album'
  })
  const [viewStorageError, setViewStorageError] = useState<string | null>(null)
  const favoritesQuery = useQuery({
    queryKey: ['favorites'],
    queryFn: () => favoritesService.list(),
  })
  const removeMutation = useMutation({
    mutationFn: async (key: string) => favoritesService.remove(key),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['favorites'] }),
  })
  const changeViewMode = (mode: CardViewMode) => {
    setViewMode(mode)
    try {
      localStorage.setItem(favoritesViewStorageKey, mode)
      setViewStorageError(null)
    } catch (error) {
      setViewStorageError(error instanceof Error ? error.message : 'Não foi possível guardar o modo de visualização')
    }
  }

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Favoritos</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        <p className="source-note">Suas cartas salvas para encontrar novamente no catálogo.</p>
        <IonButton fill="outline" onClick={() => navigate('/wishlist')}>Lista de desejos e faltantes</IonButton>
        {viewStorageError && <p className="form-error" role="alert">{viewStorageError}</p>}
        {favoritesQuery.isError ? (
          <div className="empty-state error-state">
            <h2>Falha ao carregar favoritos</h2>
            <p>{favoritesQuery.error.message}</p>
          </div>
        ) : favoritesQuery.isLoading ? (
          <div className="loading-state"><IonSpinner name="crescent" /><span>Carregando favoritos...</span></div>
        ) : !favoritesQuery.data?.length ? (
          <div className="empty-state">
            <h2>Salve cartas para voltar depois</h2>
            <p>Toque em “Adicionar aos favoritos” nos detalhes de uma carta.</p>
            <IonButton onClick={() => navigate('/catalog')}>Explorar catálogo</IonButton>
          </div>
        ) : (
          <>
          <div className="collection-view-switcher favorites-view-switcher" role="group" aria-label="Modo de visualização dos favoritos">
            {cardViewOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={viewMode === option.value}
                onClick={() => changeViewMode(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          {removeMutation.isError && <p className="form-error" role="alert">{removeMutation.error.message}</p>}
          <div className={`album-grid favorite-album-grid album-grid--${viewMode}`}>
            {favoritesQuery.data.map((favorite) => (
              <article className={`album-card favorite-album-card album-card--${viewMode}`} key={favorite.key}>
                <button
                  type="button"
                  className="album-card-art"
                  aria-label={`Abrir detalhes de ${favorite.name}`}
                  onClick={() => navigate(`/catalog/${favorite.source}/${encodeURIComponent(favorite.cardId)}?lang=${favorite.language}`)}
                >
                  <CardArtwork
                    source={favorite.source}
                    cardId={favorite.cardId}
                    language={favorite.language}
                    fallbackUrl={favorite.imageSmall}
                    alt={favorite.name}
                    placeholderClassName="album-card-placeholder"
                  />
                </button>
                <div className="album-card-info">
                  <strong>{favorite.name}</strong>
                  <span>{favorite.setName ?? 'Coleção não informada'} · {favorite.localNumber} · {favorite.language.toUpperCase()}</span>
                  <div className="album-card-actions favorite-album-actions">
                    <button
                      type="button"
                      onClick={() => navigate(`/catalog/${favorite.source}/${encodeURIComponent(favorite.cardId)}?lang=${favorite.language}`)}
                    >
                      Detalhes
                    </button>
                    <button
                      type="button"
                      className="favorite-album-remove"
                      aria-label={`Remover ${favorite.name} dos favoritos`}
                      disabled={removeMutation.isPending}
                      onClick={() => removeMutation.mutate(favorite.key)}
                    >
                      Remover dos favoritos
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
          </>
        )}
      </IonContent>
    </IonPage>
  )
}
