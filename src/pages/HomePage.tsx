import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { IonButton, IonContent, IonHeader, IonPage, IonSpinner, IonTitle, IonToolbar } from '@ionic/react'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import { cardCatalogService } from '../services/api/cardCatalogService'
import { collectionService } from '../services/collectionService'
import { favoritesService } from '../services/favoritesService'
import { collectorProfileService } from '../services/collectorProfileService'
import { profileMediaService } from '../services/profileMediaService'
import { portfolioFinanceService } from '../services/portfolioFinanceService'
import { formatMoney } from '../services/api/prices'
import type { PriceCurrency } from '../interfaces/price'
import { useAppStore } from '../store/appStore'

const emptyCollection: Awaited<ReturnType<typeof collectionService.list>> = []

function PortfolioChart({ quote }: { quote: NonNullable<Awaited<ReturnType<typeof portfolioFinanceService.summarize>>['quotes'][number]> }) {
  const points = quote.history
  if (points.length === 0) {
    return <p className="source-note">O gráfico aparece quando houver histórico real de preços guardado neste dispositivo.</p>
  }
  const values = points.map((point) => point.amount)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const spread = max - min || 1
  const coordinates = points.map((point, index) => {
    const x = points.length === 1 ? 50 : (index / (points.length - 1)) * 100
    const y = 90 - ((point.amount - min) / spread) * 75
    return `${x},${y}`
  }).join(' ')
  return (
    <div className="portfolio-chart">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`Histórico de ${quote.marketSource} em ${quote.currency}`}>
        <polyline points={coordinates} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="portfolio-chart-labels">
        <span>{points[0].date}</span>
        <strong>{formatMoney(points[points.length - 1].amount, quote.currency)}</strong>
        <span>{points[points.length - 1].date}</span>
      </div>
      <small>{quote.marketSource} · {quote.itemCount}/{quote.totalItems} cartas com observação</small>
    </div>
  )
}

export function HomePage() {
  const databaseReady = useAppStore((state) => state.databaseReady)
  const onboardingComplete = useAppStore((state) => state.onboardingComplete)
  const setOnboardingComplete = useAppStore((state) => state.setOnboardingComplete)
  const navigate = useNavigate()
  const cardsQuery = useQuery({
    queryKey: ['cards', 'local-count', 'all'],
    queryFn: () => cardCatalogService.countLocalCards('all'),
  })
  const collectionQuery = useQuery({ queryKey: ['user-collection'], queryFn: () => collectionService.list() })
  const favoritesQuery = useQuery({ queryKey: ['favorites'], queryFn: () => favoritesService.list() })
  const profileQuery = useQuery({ queryKey: ['collector-profile'], queryFn: () => collectorProfileService.get() })
  const avatarQuery = useQuery({
    queryKey: ['profile-media', 'avatar'],
    queryFn: () => profileMediaService.getUrl('avatar'),
    staleTime: Infinity,
  })
  const collection = collectionQuery.data ?? emptyCollection
  const portfolioQuery = useQuery({
    queryKey: ['portfolio-finance', collection.map((item) => `${item.key}:${item.updatedAt}`)],
    queryFn: () => portfolioFinanceService.summarize(collection),
    enabled: !collectionQuery.isLoading && !collectionQuery.isError,
  })
  const collectionCount = collection.reduce((total, item) => total + item.quantity, 0)
  const sets = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of collection) counts.set(item.setName ?? 'Coleção não informada', (counts.get(item.setName ?? 'Coleção não informada') ?? 0) + item.quantity)
    return [...counts.entries()].sort((left, right) => right[1] - left[1]).slice(0, 3)
  }, [collection])
  const quote = portfolioQuery.data?.quotes[0]
  const profile = profileQuery.data
  const recentCards = [...collection].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)).slice(0, 4)
  const topCards = quote?.cards.slice(0, 3) ?? []

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>CardDex</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        <header className="dashboard-welcome">
          <div className="dashboard-avatar">
            {avatarQuery.data ? <img src={avatarQuery.data} alt="" /> : <span>{profile?.name.trim().charAt(0).toUpperCase() || '✦'}</span>}
          </div>
          <div>
            <span className="eyebrow">SEU ESPAÇO DE COLECIONADOR</span>
            <h1>{profile?.name ? `Olá, ${profile.name}` : 'Seu álbum começa aqui'}</h1>
            <p>{profile?.nickname ? `@${profile.nickname}` : 'Um lugar para organizar as cartas que você ama.'}</p>
          </div>
          <button type="button" className="dashboard-profile-link" onClick={() => navigate('/profile')} aria-label="Editar perfil">Editar perfil</button>
        </header>
        {profileQuery.isError && <p className="form-error" role="alert">{profileQuery.error.message}</p>}

        {!onboardingComplete && (
          <section className="onboarding-card">
            <button type="button" className="onboarding-dismiss" onClick={() => setOnboardingComplete(true)} aria-label="Fechar tutorial">×</button>
            <span className="eyebrow">PRIMEIROS PASSOS</span>
            <h2>Monte seu álbum do seu jeito</h2>
            <p>Pesquise cartas, registre suas cópias e personalize seu perfil. Sua coleção fica no dispositivo e você pode exportar backups quando quiser.</p>
            <div className="onboarding-actions">
              <IonButton onClick={() => { setOnboardingComplete(true); navigate('/catalog') }}>Encontrar uma carta</IonButton>
              <IonButton fill="clear" onClick={() => { setOnboardingComplete(true); navigate('/profile') }}>Criar meu perfil</IonButton>
            </div>
          </section>
        )}

        <section className="dashboard-hero">
          <div>
            <span className="eyebrow">SUA COLEÇÃO, EM UM SÓ LUGAR</span>
            <h2>Descubra, organize e acompanhe.</h2>
            <p>Catálogo multilíngue, detalhes de impressão e informações de posse — mesmo sem criar uma conta.</p>
          </div>
          <div className="dashboard-actions">
            <IonButton onClick={() => navigate('/catalog')}>Explorar catálogo</IonButton>
            <IonButton fill="outline" onClick={() => navigate('/collection')}>Abrir álbum</IonButton>
          </div>
        </section>

        <section className="dashboard-stats" aria-label="Estatísticas da coleção">
          <article><span>Impressões disponíveis</span><strong>{cardsQuery.data?.toLocaleString('pt-BR') ?? '—'}</strong></article>
          <article><span>Cartas na coleção</span><strong>{collectionCount.toLocaleString('pt-BR')}</strong></article>
          <article><span>Cartas únicas</span><strong>{collection.length.toLocaleString('pt-BR')}</strong></article>
          <article><span>Favoritas</span><strong>{favoritesQuery.data?.length.toLocaleString('pt-BR') ?? '0'}</strong></article>
        </section>

        <section className="dashboard-section finance-dashboard">
          <div className="dashboard-section-heading">
            <div><span className="eyebrow">VALORES OBSERVADOS</span><h2>Visão financeira</h2></div>
            <span className="dashboard-section-meta">Somente dados reais salvos</span>
          </div>
          {portfolioQuery.isLoading ? (
            <div className="loading-state"><IonSpinner name="crescent" /><span>Calculando observações locais...</span></div>
          ) : portfolioQuery.isError ? (
            <p className="form-error">{portfolioQuery.error.message}</p>
          ) : portfolioQuery.data?.quotes.length ? (
            <div className="finance-dashboard-grid">
              {portfolioQuery.data.quotes.map((entry) => (
                <article className="finance-quote-card" key={`${entry.marketSource}:${entry.currency}`}>
                  <div className="finance-quote-heading"><span>{entry.marketSource}</span><small>{entry.currency}</small></div>
                  <strong>{formatMoney(entry.estimatedValue, entry.currency)}</strong>
                  <span>{entry.itemCount}/{entry.totalItems} cartas · atualizado {new Date(entry.latestFetchedAt).toLocaleDateString('pt-BR')}</span>
                  {entry.profitEstimate !== undefined ? (
                    <span className={entry.profitEstimate >= 0 ? 'finance-gain' : 'finance-loss'}>
                      {entry.profitEstimate >= 0 ? 'Valorização' : 'Desvalorização'}: {formatMoney(entry.profitEstimate, entry.currency)}
                      {entry.profitPercent !== undefined ? ` (${entry.profitPercent.toFixed(1)}%)` : ''}
                    </span>
                  ) : <span>Lucro/prejuízo indisponível: falta valor pago comparável.</span>}
                </article>
              ))}
              {quote && <PortfolioChart quote={quote} />}
            </div>
          ) : (
            <div className="finance-empty">
              <p>Os preços só aparecem depois de uma carta da coleção ter uma cotação de mercado real registrada no dispositivo.</p>
              <small>Fontes e moedas permanecem separadas; estimativa não é cotação de venda no Brasil.</small>
            </div>
          )}
          {portfolioQuery.data && Object.entries(portfolioQuery.data.investedByCurrency).length > 0 && (
            <div className="finance-invested-summary">
              <span>Total investido registrado</span>
              {(['USD', 'EUR', 'BRL'] as const).map((currency: PriceCurrency) => {
                const amount = portfolioQuery.data?.investedByCurrency[currency]
                return amount === undefined
                  ? null
                  : <strong key={currency}>{formatMoney(amount, currency)} · {currency}</strong>
              })}
            </div>
          )}
        </section>

        {recentCards.length > 0 && (
          <section className="dashboard-section">
            <div className="dashboard-section-heading">
              <div><span className="eyebrow">SEU ÁLBUM</span><h2>Adicionadas recentemente</h2></div>
              <IonButton fill="clear" onClick={() => navigate('/collection')}>Ver coleção</IonButton>
            </div>
            <div className="dashboard-card-strip">
              {recentCards.map((item) => (
                <button key={item.key} type="button" onClick={() => navigate(`/catalog/${item.source}/${encodeURIComponent(item.cardId)}?lang=${item.language ?? 'en'}`)}>
                  <CardArtwork source={item.source} cardId={item.cardId} language={item.language} fallbackUrl={item.imageSmall} alt={item.name} placeholderClassName="dashboard-card-placeholder" />
                  <strong>{item.name}</strong><small>{item.setName ?? item.cardNumber}</small>
                </button>
              ))}
            </div>
          </section>
        )}

        {topCards.length > 0 && (
          <section className="dashboard-section">
            <div className="dashboard-section-heading">
              <div><span className="eyebrow">COTAÇÕES SALVAS</span><h2>Cartas mais valiosas</h2></div>
            </div>
            <div className="dashboard-top-values">
              {topCards.map((item) => (
                <button key={item.key} type="button" onClick={() => navigate(`/catalog/${item.source}/${encodeURIComponent(item.cardId)}?lang=${item.language}`)}>
                  <CardArtwork source={item.source} cardId={item.cardId} language={item.language} fallbackUrl={item.imageSmall} alt={item.name} placeholderClassName="dashboard-card-placeholder" />
                  <span><strong>{item.name}</strong><small>{formatMoney(item.amount * item.quantity, quote?.currency ?? 'USD')} · {quote?.marketSource}</small></span>
                </button>
              ))}
            </div>
          </section>
        )}

        {sets.length > 0 && (
          <section className="dashboard-section">
            <div className="dashboard-section-heading">
              <div><span className="eyebrow">EM ANDAMENTO</span><h2>Coleções no seu álbum</h2></div>
              <IonButton fill="clear" onClick={() => navigate('/collection')}>Organizar</IonButton>
            </div>
            <div className="dashboard-set-list">
              {sets.map(([name, count]) => (
                <div key={name}><span>{name}</span><strong>{count} {count === 1 ? 'carta' : 'cartas'}</strong></div>
              ))}
            </div>
          </section>
        )}

        {favoritesQuery.data?.length ? (
          <section className="dashboard-section">
            <div className="dashboard-section-heading">
              <div><span className="eyebrow">GUARDADAS PARA DEPOIS</span><h2>Favoritas</h2></div>
              <IonButton fill="clear" onClick={() => navigate('/favorites')}>Ver todas</IonButton>
            </div>
            <div className="dashboard-card-strip">
              {favoritesQuery.data.slice(0, 4).map((favorite) => (
                <button key={favorite.key} type="button" onClick={() => navigate(`/catalog/${favorite.source}/${encodeURIComponent(favorite.cardId)}?lang=${favorite.language}`)}>
                  <CardArtwork source={favorite.source} cardId={favorite.cardId} language={favorite.language} fallbackUrl={favorite.imageSmall} alt={favorite.name} placeholderClassName="dashboard-card-placeholder" />
                  <strong>{favorite.name}</strong><small>{favorite.setName ?? favorite.localNumber}</small>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {!databaseReady && <p className="source-note">Preparando armazenamento local...</p>}
      </IonContent>
    </IonPage>
  )
}
