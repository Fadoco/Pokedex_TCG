import { lazy, Suspense, type ReactNode } from 'react'
import { IonContent, IonIcon, IonLabel, IonPage, IonRouterOutlet, IonSpinner, IonTabBar, IonTabButton, IonTabs } from '@ionic/react'
import { IonReactRouter } from '@ionic/react-router'
import { Navigate, Route, useSearchParams } from 'react-router-dom'
import { albumsOutline, compassOutline, homeOutline, personOutline, searchOutline } from 'ionicons/icons'

const HomePage = lazy(() => import('../pages/HomePage').then((module) => ({ default: module.HomePage })))
const CatalogPage = lazy(() => import('../pages/CatalogPage').then((module) => ({ default: module.CatalogPage })))
const CollectionPage = lazy(() => import('../pages/CollectionPage').then((module) => ({ default: module.CollectionPage })))
const PrintAlbumPage = lazy(() => import('../pages/PrintAlbumPage').then((module) => ({ default: module.PrintAlbumPage })))
const DeckBuilderPage = lazy(() => import('../pages/DeckBuilderPage').then((module) => ({ default: module.DeckBuilderPage })))
const FavoritesPage = lazy(() => import('../pages/FavoritesPage').then((module) => ({ default: module.FavoritesPage })))
const WishlistPage = lazy(() => import('../pages/WishlistPage').then((module) => ({ default: module.WishlistPage })))
const SettingsPage = lazy(() => import('../pages/SettingsPage').then((module) => ({ default: module.SettingsPage })))
const CardDetailPage = lazy(() => import('../pages/CardDetailPage').then((module) => ({ default: module.CardDetailPage })))
const ComparePage = lazy(() => import('../pages/ComparePage').then((module) => ({ default: module.ComparePage })))
const ScannerPage = lazy(() => import('../pages/ScannerPage').then((module) => ({ default: module.ScannerPage })))
const DiscoverPage = lazy(() => import('../pages/DiscoverPage').then((module) => ({ default: module.DiscoverPage })))
const ProfilePage = lazy(() => import('../pages/ProfilePage').then((module) => ({ default: module.ProfilePage })))
const SharePage = lazy(() => import('../pages/SharePage').then((module) => ({ default: module.SharePage })))
const AdminPage = lazy(() => import('../pages/AdminPage').then((module) => ({ default: module.AdminPage })))

function PageLoader() {
  return (
    <IonPage>
      <IonContent><div className="loading-state"><IonSpinner name="crescent" /><span>Abrindo tela...</span></div></IonContent>
    </IonPage>
  )
}

function lazyElement(page: ReactNode) {
  return <Suspense fallback={<PageLoader />}>{page}</Suspense>
}

function RootRedirect() {
  const [searchParams] = useSearchParams()
  const shareId = searchParams.get('shareId')
  const share = searchParams.get('share')
  return shareId
    ? <Navigate to={`/share?shareId=${encodeURIComponent(shareId)}`} replace />
    : share
    ? <Navigate to={`/share?share=${encodeURIComponent(share)}`} replace />
    : <Navigate to="/home" replace />
}

export function AppRoutes() {
  return (
    <IonReactRouter basename={import.meta.env.BASE_URL}>
      <IonTabs>
        <IonRouterOutlet>
          <Route path="/home" element={lazyElement(<HomePage />)} />
          <Route path="/catalog" element={lazyElement(<CatalogPage />)} />
          <Route path="/catalog/:source/:id" element={lazyElement(<CardDetailPage />)} />
          <Route path="/compare" element={lazyElement(<ComparePage />)} />
          <Route path="/scan" element={lazyElement(<ScannerPage />)} />
          <Route path="/collection" element={lazyElement(<CollectionPage />)} />
          <Route path="/collection/print" element={lazyElement(<PrintAlbumPage />)} />
          <Route path="/decks" element={lazyElement(<DeckBuilderPage />)} />
          <Route path="/favorites" element={lazyElement(<FavoritesPage />)} />
          <Route path="/wishlist" element={lazyElement(<WishlistPage />)} />
          <Route path="/settings" element={lazyElement(<SettingsPage />)} />
          <Route path="/discover" element={lazyElement(<DiscoverPage />)} />
          <Route path="/profile" element={lazyElement(<ProfilePage />)} />
          <Route path="/share" element={lazyElement(<SharePage />)} />
          <Route path="/admin" element={lazyElement(<AdminPage />)} />
          <Route path="/" element={<RootRedirect />} />
        </IonRouterOutlet>

        <IonTabBar slot="bottom">
          <IonTabButton tab="home" href="/home">
            <IonIcon icon={homeOutline} />
            <IonLabel>Inicio</IonLabel>
          </IonTabButton>
          <IonTabButton tab="catalog" href="/catalog">
            <IonIcon icon={searchOutline} />
            <IonLabel>Catalogo</IonLabel>
          </IonTabButton>
          <IonTabButton tab="collection" href="/collection">
            <IonIcon icon={albumsOutline} />
            <IonLabel>Colecao</IonLabel>
          </IonTabButton>
          <IonTabButton tab="discover" href="/discover">
            <IonIcon icon={compassOutline} />
            <IonLabel>Descobrir</IonLabel>
          </IonTabButton>
          <IonTabButton tab="profile" href="/profile">
            <IonIcon icon={personOutline} />
            <IonLabel>Perfil</IonLabel>
          </IonTabButton>
        </IonTabBar>
      </IonTabs>
    </IonReactRouter>
  )
}
