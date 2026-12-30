import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IonButton, IonContent, IonHeader, IonPage, IonSpinner, IonTitle, IonToolbar } from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import { favoritesService } from '../services/favoritesService'

export function FavoritesPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const favoritesQuery = useQuery({
    queryKey: ['favorites'],
    queryFn: () => favoritesService.list(),
  })
  const removeMutation = useMutation({
    mutationFn: async (key: string) => favoritesService.remove(key),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['favorites'] }),
  })

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Favoritos</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        <IonButton fill="outline" onClick={() => navigate('/wishlist')}>Lista de desejos e faltantes</IonButton>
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
          <div className="favorite-list">
            {favoritesQuery.data.map((favorite) => (
              <article className="favorite-card" key={favorite.key}>
                <button
                  type="button"
                  className="favorite-card-main"
                  onClick={() => navigate(`/catalog/${favorite.source}/${encodeURIComponent(favorite.cardId)}?lang=${favorite.language}`)}
                >
                  <CardArtwork
                    source={favorite.source}
                    cardId={favorite.cardId}
                    language={favorite.language}
                    fallbackUrl={favorite.imageSmall}
                    alt={favorite.name}
                    placeholderClassName="favorite-card-placeholder"
                  />
                  <span>
                    <strong>{favorite.name}</strong>
                    <small>{favorite.setName ?? 'Coleção não informada'} · {favorite.localNumber}</small>
                  </span>
                </button>
                <IonButton
                  size="small"
                  fill="clear"
                  color="danger"
                  aria-label={`Remover ${favorite.name} dos favoritos`}
                  disabled={removeMutation.isPending}
                  onClick={() => removeMutation.mutate(favorite.key)}
                >
                  Remover
                </IonButton>
              </article>
            ))}
            {removeMutation.isError && <p className="form-error">{removeMutation.error.message}</p>}
          </div>
        )}
      </IonContent>
    </IonPage>
  )
}
