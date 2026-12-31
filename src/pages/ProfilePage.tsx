import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IonButton,
  IonButtons,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonModal,
  IonPage,
  IonSelect,
  IonSelectOption,
  IonTextarea,
  IonTitle,
  IonToolbar,
} from '@ionic/react'
import { createOutline, settingsOutline } from 'ionicons/icons'
import { useNavigate } from 'react-router-dom'
import { CardArtwork } from '../components/CardArtwork'
import type { CollectorProfile } from '../interfaces/collector'
import { defaultCollectorProfile } from '../interfaces/collector'
import { summarizeProfileCollection } from '../utils/profileCollection'
import { collectorProfileService } from '../services/collectorProfileService'
import { profileMediaService } from '../services/profileMediaService'
import { favoritesService } from '../services/favoritesService'
import { collectionService } from '../services/collectionService'
import { shareService } from '../services/shareService'
import { accountService } from '../services/firebase/firebaseClient'
import { cloudShareService } from '../services/firebase/cloudShareService'
import { ProfileImageEditor } from '../components/ProfileImageEditor'
import type { User } from 'firebase/auth'

const visibilityFields: Array<{ key: keyof CollectorProfile['visibility']; label: string }> = [
  { key: 'name', label: 'Nome' },
  { key: 'nickname', label: 'Nickname' },
  { key: 'bio', label: 'Biografia' },
  { key: 'favoritePokemon', label: 'Pokémon favorito' },
  { key: 'favoriteCard', label: 'Carta favorita' },
  { key: 'collection', label: 'Cartas da coleção (nome, idioma, raridade e quantidade)' },
  { key: 'stats', label: 'Estatísticas da coleção' },
]

export function ProfilePage() {
  const avatarInput = useRef<HTMLInputElement>(null)
  const coverInput = useRef<HTMLInputElement>(null)
  const [profileDraft, setProfileDraft] = useState<CollectorProfile | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [shareError, setShareError] = useState<string | null>(null)
  const [accountUser, setAccountUser] = useState<User | null>(null)
  const [isEditing, setIsEditing] = useState(false)
  const [mediaDraft, setMediaDraft] = useState<{ key: 'avatar' | 'cover'; file: File } | null>(null)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const profileQuery = useQuery({ queryKey: ['collector-profile'], queryFn: () => collectorProfileService.get() })
  const profile = profileDraft ?? profileQuery.data ?? defaultCollectorProfile
  const setProfile = (next: CollectorProfile | ((current: CollectorProfile) => CollectorProfile)) => {
    setProfileDraft((current) => typeof next === 'function'
      ? next(current ?? profileQuery.data ?? defaultCollectorProfile)
      : next)
  }
  const favoritesQuery = useQuery({ queryKey: ['favorites'], queryFn: () => favoritesService.list() })
  const collectionQuery = useQuery({ queryKey: ['user-collection'], queryFn: () => collectionService.list() })
  const avatarQuery = useQuery({
    queryKey: ['profile-media', 'avatar'],
    queryFn: () => profileMediaService.getUrl('avatar'),
    staleTime: Infinity,
  })
  const coverQuery = useQuery({
    queryKey: ['profile-media', 'cover'],
    queryFn: () => profileMediaService.getUrl('cover'),
    staleTime: Infinity,
  })
  const saveMutation = useMutation({
    mutationFn: async () => collectorProfileService.save(profile),
    onSuccess: (saved) => {
      setProfile(saved)
      setMessage('Perfil salvo neste dispositivo.')
      setError(null)
      setIsEditing(false)
    },
    onError: (caught: Error) => setError(caught.message),
  })
  const mediaMutation = useMutation({
    mutationFn: async ({ key, file }: { key: 'avatar' | 'cover'; file: File }) => profileMediaService.save(key, file),
    onSuccess: async (_result, variables) => {
      await queryClient.invalidateQueries({ queryKey: ['profile-media', variables.key] })
      setError(null)
      setMessage('Imagem atualizada neste dispositivo.')
    },
    onError: (caught: Error) => setError(caught.message),
  })
  const shareMutation = useMutation({
    mutationFn: async () => {
      const user = accountService.currentUser()
      if (!user?.emailVerified) throw new Error('Entre e confirme o email para criar um link revogável.')
      const saved = await collectorProfileService.save(profile)
      const items = await collectionService.list()
      const snapshot = shareService.createProfileSnapshot(saved, items)
      const link = await cloudShareService.create(snapshot, 'Meu perfil CardDex')
      window.dispatchEvent(new Event('pokedex:shares-changed'))
      await shareService.shareLink(link, 'Meu perfil CardDex')
    },
    onSuccess: () => {
      setShareError(null)
      setMessage('Link do perfil compartilhado.')
    },
    onError: (caught: Error) => setShareError(caught.message),
  })
  const isReadyToShare = useMemo(
    () => Object.values(profile.visibility).some(Boolean),
    [profile.visibility],
  )

  useEffect(() => accountService.subscribe(setAccountUser, (caught) => setShareError(caught.message)), [])

  const update = (patch: Partial<CollectorProfile>) => setProfile((current) => ({ ...current, ...patch }))
  const updateVisibility = (key: keyof CollectorProfile['visibility'], checked: boolean) => {
    setProfile((current) => ({ ...current, visibility: { ...current.visibility, [key]: checked } }))
  }
  const selectFavorite = (key: string) => {
    const favorite = favoritesQuery.data?.find((item) => item.key === key)
    update({
      favoriteCard: favorite ? {
        key: favorite.key,
        cardId: favorite.cardId,
        source: favorite.source,
        language: favorite.language,
        name: favorite.name,
        imageSmall: favorite.imageSmall,
        setName: favorite.setName,
        localNumber: favorite.localNumber,
      } : undefined,
    })
  }
  const handleMedia = (key: 'avatar' | 'cover', file?: File) => {
    if (!file) return
    setMediaDraft({ key, file })
    setError(null)
    setMessage(null)
  }
  const saveCroppedMedia = async (file: File) => {
    if (!mediaDraft) return
    await mediaMutation.mutateAsync({ key: mediaDraft.key, file })
    setMediaDraft(null)
  }
  const startedDate = profile.startedAt
    ? new Date(`${profile.startedAt}T00:00:00`).toLocaleDateString('pt-BR')
    : null
  const collectionSummary = useMemo(
    () => summarizeProfileCollection(collectionQuery.data ?? []),
    [collectionQuery.data],
  )

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>Perfil do colecionador</IonTitle>
          <IonButtons slot="end">
            <IonButton fill="clear" aria-label="Editar perfil" onClick={() => setIsEditing(true)}>
              <IonIcon slot="icon-only" icon={createOutline} />
            </IonButton>
            <IonButton fill="clear" aria-label="Abrir configurações" onClick={() => navigate('/settings')}>
              <IonIcon slot="icon-only" icon={settingsOutline} />
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent className="ion-padding">
        <section className="profile-hero" style={coverQuery.data ? { backgroundImage: `linear-gradient(180deg,rgba(8,10,14,.08),rgba(8,10,14,.88)),url("${coverQuery.data}")` } : undefined}>
          <div className="profile-identity">
            <div className="profile-avatar" aria-hidden="true">
              {avatarQuery.data ? <img src={avatarQuery.data} alt="Foto do perfil" /> : <span>{profile.name.trim().charAt(0).toUpperCase() || '✦'}</span>}
            </div>
            <div>
              <span className="eyebrow">COLECIONADOR</span>
              <h1>{profile.name || 'Seu perfil CardDex'}</h1>
              <p>{profile.nickname ? `@${profile.nickname.replace(/^@+/, '')}` : 'Seu espaço para organizar e mostrar sua coleção'}</p>
            </div>
          </div>
        </section>

        {profileQuery.isError && <p className="form-error" role="alert">{profileQuery.error.message}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {message && <p className="success-note" role="status">{message}</p>}
        {mediaMutation.isError && <p className="form-error" role="alert">{mediaMutation.error.message}</p>}
        {favoritesQuery.isError && <p className="form-error" role="alert">{favoritesQuery.error.message}</p>}
        <section className="profile-stats-strip" aria-label="Resumo da coleção">
          <article>
            <strong>{collectionQuery.isLoading || collectionQuery.isError ? '—' : collectionSummary.totalQuantity.toLocaleString('pt-BR')}</strong>
            <span>Exemplares</span>
          </article>
          <article>
            <strong>{collectionQuery.isLoading || collectionQuery.isError ? '—' : collectionSummary.uniqueCards.toLocaleString('pt-BR')}</strong>
            <span>Cartas únicas</span>
          </article>
          <article>
            <strong>{favoritesQuery.isLoading || favoritesQuery.isError ? '—' : (favoritesQuery.data?.length ?? 0).toLocaleString('pt-BR')}</strong>
            <span>Favoritas</span>
          </article>
        </section>

        <section className="profile-collection-section" aria-labelledby="profile-collection-heading">
          <div className="profile-section-heading">
            <div>
              <span className="eyebrow">DO SEU ÁLBUM</span>
              <h2 id="profile-collection-heading">Minhas cartas</h2>
              <p className="profile-section-description">Adicionadas mais recentemente</p>
            </div>
            <IonButton fill="clear" onClick={() => navigate('/collection')}>Ver coleção</IonButton>
          </div>
          {collectionQuery.isError ? (
            <p className="form-error" role="alert">{collectionQuery.error.message}</p>
          ) : collectionQuery.isLoading ? (
            <p className="source-note" role="status">Carregando seu álbum...</p>
          ) : collectionSummary.recentCards.length ? (
            <div className="profile-collection-grid">
              {collectionSummary.recentCards.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className="profile-collection-card"
                  aria-label={`Abrir ${item.name}, ${item.quantity} ${item.quantity === 1 ? 'exemplar' : 'exemplares'}`}
                  onClick={() => navigate(`/catalog/${item.source}/${encodeURIComponent(item.cardId)}?lang=${item.language ?? 'en'}`)}
                >
                  <span className="profile-collection-art">
                    <CardArtwork
                      source={item.source}
                      cardId={item.cardId}
                      language={item.language}
                      fallbackUrl={item.imageSmall}
                      alt={item.name}
                      imageClassName="profile-collection-image"
                      placeholderClassName="profile-collection-placeholder"
                    />
                    <span className="profile-card-quantity" aria-hidden="true">×{item.quantity}</span>
                  </span>
                  <span className="profile-collection-caption">
                    <strong>{item.name}</strong>
                    <small>{item.setName ?? 'Coleção não informada'} · {item.cardNumber}</small>
                    <span>{item.rarity ?? (item.language ?? 'en').toUpperCase()}</span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="profile-empty-album">
              <span className="profile-empty-icon" aria-hidden="true">✦</span>
              <div>
                <h3>Seu álbum está começando</h3>
                <p>As cartas que você adicionar à coleção aparecerão aqui.</p>
              </div>
              <IonButton onClick={() => navigate('/catalog')}>Explorar catálogo</IonButton>
            </div>
          )}
        </section>

        {(profile.bio || profile.favoritePokemon || startedDate || profile.favoriteCard) && (
          <section className="profile-about-section" aria-labelledby="profile-about-heading">
            <div className="profile-section-heading">
              <div><span className="eyebrow">SOBRE VOCÊ</span><h2 id="profile-about-heading">O colecionador</h2></div>
            </div>
            <div className="profile-details-grid">
              {profile.bio && (
                <article className="profile-detail-card profile-detail-bio">
                  <span>Sobre mim</span>
                  <p>{profile.bio}</p>
                </article>
              )}
              {profile.favoritePokemon && (
                <article className="profile-detail-card">
                  <span>Pokémon favorito</span>
                  <strong>{profile.favoritePokemon}</strong>
                </article>
              )}
              {startedDate && (
                <article className="profile-detail-card">
                  <span>Colecionando desde</span>
                  <strong>{startedDate}</strong>
                </article>
              )}
              {profile.favoriteCard && (
                <article className="profile-detail-card profile-detail-favorite">
                  <span>Carta favorita</span>
                  <button
                    type="button"
                    className="profile-favorite-card"
                    aria-label={`Abrir detalhes de ${profile.favoriteCard.name}`}
                    onClick={() => navigate(`/catalog/${profile.favoriteCard?.source}/${encodeURIComponent(profile.favoriteCard?.cardId ?? '')}?lang=${profile.favoriteCard?.language}`)}
                  >
                    <CardArtwork
                      source={profile.favoriteCard.source}
                      cardId={profile.favoriteCard.cardId}
                      language={profile.favoriteCard.language}
                      fallbackUrl={profile.favoriteCard.imageSmall}
                      alt={profile.favoriteCard.name}
                      imageClassName="profile-favorite-art"
                      placeholderClassName="profile-favorite-placeholder"
                    />
                    <span>
                      <strong>{profile.favoriteCard.name}</strong>
                      <small>{profile.favoriteCard.setName || profile.favoriteCard.localNumber}</small>
                    </span>
                  </button>
                </article>
              )}
            </div>
          </section>
        )}
      </IonContent>
      <IonModal isOpen={isEditing} onDidDismiss={() => setIsEditing(false)}>
        <IonHeader>
          <IonToolbar>
            <IonTitle>Editar perfil</IonTitle>
            <IonButtons slot="end">
              <IonButton onClick={() => setIsEditing(false)}>Fechar</IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>
        <IonContent className="ion-padding">
          <section className="profile-form-panel">
            <div className="profile-section-heading">
              <div><span className="eyebrow">SUA IDENTIDADE</span><h2>Sobre você</h2></div>
            </div>
            <p className="profile-edit-hint">Foto, capa e identidade ficam neste dispositivo até você escolher o que compartilhar.</p>
            {profileQuery.isLoading && <p className="source-note">Carregando perfil salvo...</p>}
            {profileQuery.isError && <p className="form-error" role="alert">{profileQuery.error.message}</p>}
            <input ref={coverInput} className="hidden-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { handleMedia('cover', event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
            <input ref={avatarInput} className="hidden-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { handleMedia('avatar', event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
            <div className="profile-media-actions">
              <IonButton fill="outline" onClick={() => avatarInput.current?.click()}>Alterar foto</IonButton>
              <IonButton fill="outline" onClick={() => coverInput.current?.click()}>Alterar capa</IonButton>
            </div>
            <p className="profile-media-note">Ajuste o recorte, a posição e o zoom antes de salvar a imagem.</p>
            <div className="profile-field-grid">
              <div className="profile-field-group">
                <h3>Identidade</h3>
                <IonInput disabled={profileQuery.isLoading} label="Nome" labelPlacement="stacked" maxlength={80} value={profile.name} onIonInput={(event) => update({ name: String(event.detail.value ?? '') })} />
                <IonInput disabled={profileQuery.isLoading} label="Nickname" labelPlacement="stacked" maxlength={32} placeholder="ex.: treinador123" value={profile.nickname} onIonInput={(event) => update({ nickname: String(event.detail.value ?? '') })} />
                <IonTextarea disabled={profileQuery.isLoading} label="Biografia" labelPlacement="stacked" maxlength={500} autoGrow value={profile.bio} onIonInput={(event) => update({ bio: String(event.detail.value ?? '') })} />
              </div>
              <div className="profile-field-group">
                <h3>Seu álbum</h3>
                <IonInput disabled={profileQuery.isLoading} label="Pokémon favorito" labelPlacement="stacked" maxlength={80} value={profile.favoritePokemon} onIonInput={(event) => update({ favoritePokemon: String(event.detail.value ?? '') })} />
                <IonInput disabled={profileQuery.isLoading} label="Início da coleção" labelPlacement="stacked" type="date" value={profile.startedAt ?? ''} onIonInput={(event) => update({ startedAt: String(event.detail.value ?? '') || undefined })} />
                <IonSelect disabled={profileQuery.isLoading} label="Carta favorita" labelPlacement="stacked" interface="popover" value={profile.favoriteCard?.key ?? ''} onIonChange={(event) => selectFavorite(String(event.detail.value ?? ''))}>
                  <IonSelectOption value="">Nenhuma selecionada</IonSelectOption>
                  {(favoritesQuery.data ?? []).map((favorite) => (
                    <IonSelectOption key={favorite.key} value={favorite.key}>{favorite.name} · {favorite.localNumber} · {favorite.language}</IonSelectOption>
                  ))}
                </IonSelect>
                {!favoritesQuery.data?.length && <IonButton fill="clear" onClick={() => navigate('/favorites')}>Escolha cartas nos favoritos</IonButton>}
              </div>
            </div>
            <IonButton expand="block" onClick={() => saveMutation.mutate()} disabled={profileQuery.isLoading || saveMutation.isPending}>
              {saveMutation.isPending ? 'Salvando...' : 'Salvar perfil'}
            </IonButton>
            {error && <p className="form-error" role="alert">{error}</p>}
            {message && <p className="success-note" role="status">{message}</p>}
            {mediaMutation.isError && <p className="form-error" role="alert">{mediaMutation.error.message}</p>}
          </section>

          <section className="profile-form-panel">
            <div className="profile-section-heading">
              <div><span className="eyebrow">VOCÊ ESCOLHE</span><h2>O que pode ser compartilhado?</h2></div>
            </div>
            <p className="source-note">Nada é público automaticamente. O link revogável contém somente os campos marcados e um snapshot, expira em 30 dias e pode ser copiado ou revogado nas configurações da conta. Revogar impede novos acessos pelo link, mas não apaga cópias já feitas. Custos, notas e local de armazenamento não são compartilhados.</p>
            <div className="profile-visibility-list">
              {visibilityFields.map((field) => (
                <IonCheckbox
                  key={field.key}
                  checked={profile.visibility[field.key]}
                  disabled={profileQuery.isLoading}
                  labelPlacement="end"
                  onIonChange={(event) => updateVisibility(field.key, event.detail.checked)}
                >
                  {field.label}
                </IonCheckbox>
              ))}
            </div>
            <IonButton
              expand="block"
              fill="outline"
              disabled={profileQuery.isLoading || !isReadyToShare || shareMutation.isPending || !accountUser?.emailVerified || !shareService.canCreatePublicLink()}
              onClick={() => shareMutation.mutate()}
            >
              {shareMutation.isPending ? 'Preparando link...' : 'Criar link revogável'}
            </IonButton>
            {!accountUser?.emailVerified && <p className="source-note">Entre em uma conta verificada para criar e revogar links de perfil.</p>}
            {!shareService.canCreatePublicLink() && <p className="source-note">Para links acessíveis a amigos, publique primeiro o app em um endereço HTTPS público.</p>}
            {shareError && <p className="form-error" role="alert">{shareError}</p>}
          </section>
        </IonContent>
      </IonModal>
      {mediaDraft && (
        <ProfileImageEditor
          key={`${mediaDraft.key}-${mediaDraft.file.name}-${mediaDraft.file.lastModified}-${mediaDraft.file.size}`}
          mediaKey={mediaDraft.key}
          file={mediaDraft.file}
          saving={mediaMutation.isPending}
          onCancel={() => setMediaDraft(null)}
          onSave={saveCroppedMedia}
        />
      )}
    </IonPage>
  )
}
