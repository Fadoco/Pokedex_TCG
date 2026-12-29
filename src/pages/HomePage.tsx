import { useQuery } from '@tanstack/react-query'
import { IonButton, IonContent, IonHeader, IonPage, IonTitle, IonToolbar } from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { cardCatalogService } from '../services/api/cardCatalogService'
import { collectionService } from '../services/collectionService'
import { favoritesService } from '../services/favoritesService'
import { comparisonService } from '../services/comparisonService'
import { useAppStore } from '../store/appStore'

export function HomePage() {
  const databaseReady = useAppStore((state) => state.databaseReady)
  const catalogLanguage = useAppStore((state) => state.catalogLanguage)
  const navigate = useNavigate()
  const cardsQuery = useQuery({
    queryKey: ['cards', 'local-count', catalogLanguage],
    queryFn: () => cardCatalogService.countLocalCards(catalogLanguage),
  })
  const collectionQuery = useQuery({
    queryKey: ['user-collection'],
    queryFn: () => collectionService.list(),
  })
  const favoritesQuery = useQuery({
    queryKey: ['favorites'],
    queryFn: () => favoritesService.list(),
  })
  const comparisonQuery = useQuery({
    queryKey: ['card-comparison'],
    queryFn: () => comparisonService.list(),
  })
  const collectionCount = collectionQuery.data?.reduce((total, item) => total + item.quantity, 0)
  const uniqueCollectionCount = collectionQuery.data?.length ?? 0

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>Pokedex TCG</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent className="ion-padding">
        <section className="hero-panel">
          <span className="eyebrow">ENCICLOPEDIA DIGITAL</span>
          <h1>Encontre cada carta</h1>
          <p>Catalogo, colecao pessoal e dados para colecionadores.</p>
          <div className="status-chip">
            Banco local: {databaseReady ? 'preparado' : 'inicializando'}
          </div>
          <div className="hero-actions">
            <IonButton onClick={() => navigate('/catalog')}>Explorar cartas</IonButton>
            <IonButton fill="outline" onClick={() => navigate('/scan')}>Ler uma carta</IonButton>
          </div>
        </section>
        <div className="metric-grid">
          <article><strong>{cardsQuery.data?.toLocaleString('pt-BR') ?? '--'}</strong><span>Cartas sincronizadas</span></article>
          <article><strong>{uniqueCollectionCount.toLocaleString('pt-BR')}</strong><span>Cartas diferentes na coleção</span></article>
          <article><strong>{collectionCount?.toLocaleString('pt-BR') ?? '0'}</strong><span>Exemplares na coleção</span></article>
          <article><strong>{favoritesQuery.data?.length.toLocaleString('pt-BR') ?? '0'}</strong><span>Favoritos</span></article>
          <article><strong>{comparisonQuery.data?.length.toLocaleString('pt-BR') ?? '0'}</strong><span>No comparador</span></article>
        </div>
      </IonContent>
    </IonPage>
  )
}
