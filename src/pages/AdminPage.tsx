import { useCallback, useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IonButton,
  IonContent,
  IonHeader,
  IonInput,
  IonPage,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
} from '@ionic/react'
import type { User } from 'firebase/auth'
import { accountService } from '../services/firebase/firebaseClient'
import {
  adminService,
  type AdminPriceCurrency,
} from '../services/firebase/adminService'

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível concluir a operação administrativa.'
}

function shortUid(uid: string) {
  return `${uid.slice(0, 7)}…${uid.slice(-4)}`
}

export function AdminPage() {
  const [user, setUser] = useState<User | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)
  const [cardId, setCardId] = useState('')
  const [cardName, setCardName] = useState('')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState<AdminPriceCurrency>('BRL')
  const [source, setSource] = useState('')
  const [observedOn, setObservedOn] = useState('')
  const queryClient = useQueryClient()

  const handleUserChange = useCallback((nextUser: User | null) => {
    setUser(nextUser)
    setAuthError(null)
  }, [])
  const handleAuthError = useCallback((error: Error) => setAuthError(error.message), [])

  useEffect(() => accountService.subscribe(handleUserChange, handleAuthError), [
    handleAuthError,
    handleUserChange,
  ])

  const adminUid = user?.emailVerified ? user.uid : null
  const roleQuery = useQuery({
    queryKey: ['admin-role', adminUid],
    queryFn: () => {
      if (!adminUid) throw new Error('Entre com uma conta confirmada.')
      return adminService.getRole(adminUid)
    },
    enabled: Boolean(adminUid),
  })
  const role = roleQuery.data
  const canDashboard = role?.active === true && role.capabilities.includes('dashboard')
  const canModerateLinks = role?.active === true && role.capabilities.includes('moderate_public_links')
  const canManagePrices = role?.active === true && role.capabilities.includes('manage_catalog_prices')

  const dashboardQuery = useQuery({
    queryKey: ['admin-dashboard', adminUid],
    queryFn: () => {
      if (!adminUid) throw new Error('Entre com uma conta confirmada.')
      return adminService.getDashboard(adminUid)
    },
    enabled: Boolean(adminUid && canDashboard),
  })
  const sharesQuery = useQuery({
    queryKey: ['admin-shares', adminUid],
    queryFn: () => {
      if (!adminUid) throw new Error('Entre com uma conta confirmada.')
      return adminService.listActiveShares(adminUid)
    },
    enabled: Boolean(adminUid && canModerateLinks),
  })
  const pricesQuery = useQuery({
    queryKey: ['admin-prices', adminUid],
    queryFn: () => {
      if (!adminUid) throw new Error('Entre com uma conta confirmada.')
      return adminService.listPriceEntries(adminUid)
    },
    enabled: Boolean(adminUid && canManagePrices),
  })

  const revokeMutation = useMutation({
    mutationFn: (shareId: string) => {
      if (!adminUid) throw new Error('Entre com uma conta confirmada.')
      return adminService.revokeShare(adminUid, shareId)
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-shares', adminUid] }),
        queryClient.invalidateQueries({ queryKey: ['admin-dashboard', adminUid] }),
      ])
    },
  })
  const addPriceMutation = useMutation({
    mutationFn: () => {
      if (!adminUid) throw new Error('Entre com uma conta confirmada.')
      const observedAt = new Date(`${observedOn}T12:00:00.000Z`)
      return adminService.addPriceEntry(adminUid, {
        cardId,
        cardName,
        amount: Number(amount),
        currency,
        source,
        observedAt,
      })
    },
    onSuccess: async () => {
      setCardId('')
      setCardName('')
      setAmount('')
      setSource('')
      setObservedOn('')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-prices', adminUid] }),
        queryClient.invalidateQueries({ queryKey: ['admin-dashboard', adminUid] }),
      ])
    },
  })

  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID
  const authConsoleUrl = `https://console.firebase.google.com/project/${projectId}/authentication/users`

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Painel administrativo</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        {!user?.emailVerified && (
          <section className="profile-form-panel">
            <h2>Entre com uma conta confirmada</h2>
            <p className="source-note">O painel exige uma conta Firebase verificada.</p>
            {authError && <p className="form-error" role="alert">{authError}</p>}
          </section>
        )}
        {user?.emailVerified && roleQuery.isLoading && (
          <p className="source-note">Verificando permissões administrativas...</p>
        )}
        {roleQuery.isError && <p className="form-error" role="alert">{messageFrom(roleQuery.error)}</p>}
        {user?.emailVerified && roleQuery.isSuccess && !role?.active && (
          <section className="profile-form-panel">
            <h2>Acesso administrativo não habilitado</h2>
            <p className="source-note">Esta conta não possui um papel administrativo ativo. As permissões não podem ser concedidas pelo app.</p>
          </section>
        )}
        {role?.active && (
          <>
            <section className="profile-form-panel">
              <div className="profile-section-heading">
                <div><span className="eyebrow">CARDDEX</span><h2>Visão geral</h2></div>
              </div>
              {canDashboard && dashboardQuery.isLoading && <p className="source-note">Carregando indicadores...</p>}
              {dashboardQuery.isError && <p className="form-error" role="alert">{messageFrom(dashboardQuery.error)}</p>}
              {canDashboard && dashboardQuery.data && (
                <div className="profile-stats-strip">
                  <article><strong>{dashboardQuery.data.shareCount.toLocaleString('pt-BR')}</strong><span>Links compartilhados</span></article>
                  <article><strong>{dashboardQuery.data.priceEntryCount.toLocaleString('pt-BR')}</strong><span>Registros manuais de preço</span></article>
                </div>
              )}
              <p className="source-note">
                Coleções privadas não são visíveis neste painel. No plano Spark, o gerenciamento de contas do Firebase continua no Console.
              </p>
              <IonButton fill="outline" href={authConsoleUrl} target="_blank" rel="noopener noreferrer">
                Abrir usuários no Firebase Console
              </IonButton>
            </section>

            {canModerateLinks && (
              <section className="profile-form-panel">
                <div className="profile-section-heading">
                  <div><span className="eyebrow">MODERAÇÃO</span><h2>Links públicos ativos</h2></div>
                </div>
                <p className="source-note">Os snapshots desta lista foram publicados pelos próprios colecionadores. Revogar bloqueia novos acessos ao link.</p>
                {sharesQuery.isLoading && <p className="source-note">Carregando links...</p>}
                {sharesQuery.isError && <p className="form-error" role="alert">{messageFrom(sharesQuery.error)}</p>}
                {sharesQuery.data?.length === 0 && <p className="source-note">Nenhum link ativo encontrado.</p>}
                {sharesQuery.data?.map((share) => (
                  <div className="admin-item-row" key={share.id}>
                    <span>
                      <strong>{share.title}</strong>
                      <small>Criado por {shortUid(share.ownerId)} · vence {share.expiresAt.toLocaleDateString('pt-BR')}</small>
                    </span>
                    <IonButton
                      size="small"
                      fill="outline"
                      disabled={revokeMutation.isPending}
                      onClick={() => revokeMutation.mutate(share.id)}
                    >
                      Revogar
                    </IonButton>
                  </div>
                ))}
                {revokeMutation.isError && <p className="form-error" role="alert">{messageFrom(revokeMutation.error)}</p>}
              </section>
            )}

            {canManagePrices && (
              <section className="profile-form-panel">
                <div className="profile-section-heading">
                  <div><span className="eyebrow">CURADORIA MANUAL</span><h2>Preços por carta</h2></div>
                </div>
                <p className="source-note">
                  Adicione apenas valores conferidos por você. Informe fonte, moeda e data; não há cotação automática nem garantia de preço de venda.
                </p>
                <div className="admin-price-form">
                  <IonInput label="ID da carta" maxlength={300} value={cardId} onIonInput={(event) => setCardId(String(event.detail.value ?? ''))} />
                  <IonInput label="Nome da carta" maxlength={200} value={cardName} onIonInput={(event) => setCardName(String(event.detail.value ?? ''))} />
                  <IonInput label="Valor observado" type="number" min="0.01" step="0.01" value={amount} onIonInput={(event) => setAmount(String(event.detail.value ?? ''))} />
                  <IonSelect label="Moeda" value={currency} onIonChange={(event) => setCurrency(event.detail.value as AdminPriceCurrency)}>
                    {(['BRL', 'USD', 'EUR', 'JPY', 'GBP', 'CAD', 'AUD'] as const).map((code) => (
                      <IonSelectOption key={code} value={code}>{code}</IonSelectOption>
                    ))}
                  </IonSelect>
                  <IonInput label="Fonte consultada" maxlength={120} value={source} onIonInput={(event) => setSource(String(event.detail.value ?? ''))} />
                  <IonInput label="Data da observação" type="date" value={observedOn} onIonInput={(event) => setObservedOn(String(event.detail.value ?? ''))} />
                </div>
                <IonButton
                  expand="block"
                  disabled={addPriceMutation.isPending || !cardId.trim() || !cardName.trim() || !amount || !source.trim() || !observedOn}
                  onClick={() => addPriceMutation.mutate()}
                >
                  {addPriceMutation.isPending ? 'Salvando...' : 'Salvar registro manual'}
                </IonButton>
                {addPriceMutation.isError && <p className="form-error" role="alert">{messageFrom(addPriceMutation.error)}</p>}
                {addPriceMutation.isSuccess && <p className="success-note" role="status">Registro salvo com fonte, moeda e data.</p>}
                {pricesQuery.isLoading && <p className="source-note">Carregando registros...</p>}
                {pricesQuery.isError && <p className="form-error" role="alert">{messageFrom(pricesQuery.error)}</p>}
                {pricesQuery.data?.map((entry) => (
                  <div className="admin-item-row" key={entry.id}>
                    <span>
                      <strong>{entry.cardName} · {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: entry.currency }).format(entry.amount)}</strong>
                      <small>{entry.cardId} · {entry.source} · {entry.observedAt.toLocaleDateString('pt-BR')}</small>
                    </span>
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </IonContent>
    </IonPage>
  )
}
