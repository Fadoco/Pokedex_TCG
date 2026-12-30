import { useQuery } from '@tanstack/react-query'
import { IonButton, IonContent, IonHeader, IonPage, IonSpinner, IonTitle, IonToolbar } from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import { favoritesService } from '../services/favoritesService'
import { comparisonService } from '../services/comparisonService'

const discoveryActions = [
  { title: 'Identificar uma carta', copy: 'Use a câmera ou escolha uma foto para procurar pelo texto impresso.', href: '/scan', icon: '⌕' },
  { title: 'Lista de desejos', copy: 'Acompanhe cartas faltantes por expansão e idioma.', href: '/wishlist', icon: '☆' },
  { title: 'Comparar cartas', copy: 'Compare atributos de até três cartas salvas no comparador.', href: '/compare', icon: '⇄' },
  { title: 'Abrir favoritos', copy: 'Volte rapidamente às cartas que você marcou.', href: '/favorites', icon: '♡' },
]

export function DiscoverPage() {
  const navigate = useNavigate()
  const favoritesQuery = useQuery({ queryKey: ['favorites'], queryFn: () => favoritesService.list() })
  const comparisonQuery = useQuery({ queryKey: ['card-comparison'], queryFn: () => comparisonService.list() })

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Descobrir</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        <header className="discover-heading">
          <span className="eyebrow">EXPLORE O UNIVERSO TCG</span>
          <h1>Descobrir</h1>
          <p>Encontre cartas, organize ideias e volte aos seus destaques.</p>
        </header>
        <section className="discover-action-grid">
          {discoveryActions.map((action) => (
            <button key={action.href} type="button" className="discover-action-card" onClick={() => navigate(action.href)}>
              <span aria-hidden="true">{action.icon}</span>
              <strong>{action.title}</strong>
              <small>{action.copy}</small>
            </button>
          ))}
        </section>
        <div className="discover-counts">
          <span>{favoritesQuery.data?.length ?? 0} favoritas</span>
          <span>{comparisonQuery.data?.length ?? 0}/3 no comparador</span>
        </div>
        <section className="discover-favorites">
          <div className="profile-section-heading">
            <div><span className="eyebrow">GUARDADAS</span><h2>Favoritas recentes</h2></div>
            <IonButton fill="clear" onClick={() => navigate('/favorites')}>Ver todas</IonButton>
          </div>
          {favoritesQuery.isLoading ? (
            <div className="loading-state"><IonSpinner name="crescent" /></div>
          ) : favoritesQuery.isError ? (
            <p className="form-error">{favoritesQuery.error.message}</p>
          ) : favoritesQuery.data?.length ? (
            <div className="discover-favorite-strip">
              {favoritesQuery.data.slice(0, 8).map((favorite) => (
                <button
                  type="button"
                  key={favorite.key}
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
                  <span>{favorite.name}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="album-empty-state compact-empty">
              <h3>Suas favoritas aparecem aqui</h3>
              <p>Marque cartas no catálogo para encontrá-las rapidamente.</p>
              <IonButton fill="outline" onClick={() => navigate('/catalog')}>Explorar catálogo</IonButton>
            </div>
          )}
        </section>
      </IonContent>
    </IonPage>
  )
}
