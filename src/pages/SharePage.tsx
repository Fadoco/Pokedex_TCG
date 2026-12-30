import { useEffect, useMemo, useState } from 'react'
import { IonContent, IonHeader, IonPage, IonSpinner, IonTitle, IonToolbar } from '@ionic/react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import { shareService } from '../services/shareService'
import type { ShareSnapshot, SharedCard } from '../interfaces/share'
import { cloudShareService } from '../services/firebase/cloudShareService'

function SharedCardTile({ card, onOpen }: { card: SharedCard; onOpen: () => void }) {
  return (
    <button type="button" className="shared-card-tile" onClick={onOpen}>
      <CardArtwork
        source={card.source}
        cardId={card.id}
        language={card.language}
        fallbackUrl={card.imageSmall}
        alt={card.name}
        placeholderClassName="shared-card-placeholder"
      />
      <span className="shared-card-caption">
        <strong>{card.name}</strong>
        <small>{card.setName ?? 'Coleção não informada'} · {card.cardNumber}</small>
        {card.rarity && <small>{card.rarity}</small>}
        {card.quantity !== undefined && <small>Quantidade {card.quantity}</small>}
      </span>
    </button>
  )
}

export function SharePage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const shareId = searchParams.get('shareId') ?? ''
  const value = searchParams.get('share') ?? ''
  const [cloudResponse, setCloudResponse] = useState<{ id: string; snapshot?: ShareSnapshot; error?: string } | null>(null)
  const decoded = useMemo((): { snapshot: ShareSnapshot } | { error: string } => {
    try {
      return { snapshot: shareService.decodeLink(value) }
    } catch (caught) {
      return { error: caught instanceof Error ? caught.message : 'Este link não é válido' }
    }
  }, [value])
  useEffect(() => {
    if (!shareId) return
    let active = true
    void cloudShareService.read(shareId).then((snapshot) => {
      if (active) setCloudResponse({ id: shareId, snapshot })
    }).catch((caught: unknown) => {
      if (active) setCloudResponse({
        id: shareId,
        error: caught instanceof Error ? caught.message : 'Este link foi revogado ou expirou.',
      })
    })
    return () => { active = false }
  }, [shareId])

  const cloudMatches = cloudResponse?.id === shareId
  const loadingCloudShare = Boolean(shareId && !cloudMatches)
  const shareError = shareId
    ? cloudMatches ? cloudResponse?.error : undefined
    : 'error' in decoded ? decoded.error : undefined
  const snapshot = shareId
    ? cloudMatches ? cloudResponse?.snapshot : undefined
    : 'snapshot' in decoded ? decoded.snapshot : undefined

  if (loadingCloudShare) {
    return (
      <IonPage>
        <IonHeader><IonToolbar><IonTitle>CardDex compartilhado</IonTitle></IonToolbar></IonHeader>
        <IonContent className="ion-padding">
          <div className="loading-state"><IonSpinner name="crescent" /><span>Verificando o link...</span></div>
        </IonContent>
      </IonPage>
    )
  }

  if (shareError || !snapshot) {
    return (
      <IonPage>
        <IonHeader><IonToolbar><IonTitle>Link indisponível</IonTitle></IonToolbar></IonHeader>
        <IonContent className="ion-padding">
          <div className="empty-state error-state"><h2>Não foi possível abrir este álbum</h2><p>{shareError ?? 'Este link não contém um snapshot válido.'}</p></div>
        </IonContent>
      </IonPage>
    )
  }

  const cards = snapshot.collection ?? (snapshot.card ? [snapshot.card] : [])
  const profile = snapshot.profile

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>CardDex compartilhado</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        <header className="shared-hero">
          <span className="eyebrow">{snapshot.title === 'Lista de trocas' ? 'CARTAS DISPONÍVEIS PARA TROCA' : 'ÁLBUM COMPARTILHADO'}</span>
          <h1>{profile?.name ?? profile?.nickname ?? (snapshot.card ? snapshot.card.name : snapshot.title ?? 'Coleção CardDex')}</h1>
          {profile?.nickname && <p>@{profile.nickname}</p>}
          {profile?.bio && <p className="shared-bio">{profile.bio}</p>}
          {profile?.favoritePokemon && <span className="shared-favorite">Pokémon favorito: {profile.favoritePokemon}</span>}
        </header>
        {profile?.favoriteCard && (
          <section className="shared-highlight">
            <h2>Carta favorita</h2>
            <SharedCardTile
              card={profile.favoriteCard}
              onOpen={() => navigate(`/catalog/${profile.favoriteCard?.source}/${encodeURIComponent(profile.favoriteCard?.id ?? '')}?lang=${profile.favoriteCard?.language}`)}
            />
          </section>
        )}
        {snapshot.stats && (
          <section className="shared-stats">
            <article><strong>{snapshot.stats.totalCards.toLocaleString('pt-BR')}</strong><span>Exemplares</span></article>
            <article><strong>{snapshot.stats.uniqueCards.toLocaleString('pt-BR')}</strong><span>Impressões</span></article>
          </section>
        )}
        {snapshot.card && !snapshot.collection && (
          <section className="shared-highlight">
            <SharedCardTile
              card={snapshot.card}
              onOpen={() => navigate(`/catalog/${snapshot.card?.source}/${encodeURIComponent(snapshot.card?.id ?? '')}?lang=${snapshot.card?.language}`)}
            />
          </section>
        )}
        {snapshot.collection && (
          <section className="shared-collection">
            <div className="profile-section-heading">
              <div><span className="eyebrow">{snapshot.title === 'Lista de trocas' ? 'LISTA PÚBLICA DE TROCAS' : 'COLEÇÃO PÚBLICA'}</span><h2>{cards.length.toLocaleString('pt-BR')} cartas</h2></div>
            </div>
            <div className="shared-card-grid">
              {cards.map((card, index) => (
                <SharedCardTile
                  key={`${card.source}:${card.language}:${card.id}:${index}`}
                  card={card}
                  onOpen={() => navigate(`/catalog/${card.source}/${encodeURIComponent(card.id)}?lang=${card.language}`)}
                />
              ))}
            </div>
          </section>
        )}
        <p className="source-note shared-disclaimer">Snapshot criado em {new Date(snapshot.createdAt).toLocaleDateString('pt-BR')}. Dados de posse como preço pago, notas e local de armazenamento não são compartilhados.</p>
      </IonContent>
    </IonPage>
  )
}
