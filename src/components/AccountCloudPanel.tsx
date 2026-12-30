import { useCallback, useEffect, useState } from 'react'
import {
  IonAlert,
  IonButton,
  IonCheckbox,
  IonInput,
  IonItem,
  IonList,
  IonSpinner,
} from '@ionic/react'
import type { User } from 'firebase/auth'
import { accountService, isFirebaseConfigured } from '../services/firebase/firebaseClient'
import {
  cloudSyncErrorMessage,
  collectionSyncService,
  type CloudSyncStatus,
} from '../services/firebase/collectionSyncService'
import { cloudShareService, type CloudShare } from '../services/firebase/cloudShareService'
import { friendService, type FriendRequest } from '../services/firebase/friendService'
import { personalDataSyncService } from '../services/firebase/personalDataSyncService'
import { collectionService } from '../services/collectionService'

const syncPreferenceKey = (uid: string) => `pokedex:cloud-sync:enabled:${uid}`
const personalSyncPreferenceKey = (uid: string) => `pokedex:cloud-data-sync:enabled:${uid}`

function messageFrom(error: unknown) {
  return cloudSyncErrorMessage(error, 'Não foi possível concluir a operação.')
}

function shortUid(uid: string) {
  return `${uid.slice(0, 7)}…${uid.slice(-4)}`
}

function syncTimestampKey(uid: string, scope: 'collection' | 'personal') {
  return `carddex:cloud-sync:last-success:${uid}:${scope}`
}

function formatSyncTime(value: string) {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString('pt-BR') : 'Ainda não registrada neste dispositivo'
}

export function AccountCloudPanel({ onUserChange }: { onUserChange: (user: User | null) => void }) {
  const [user, setUser] = useState<User | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [myInviteCode, setMyInviteCode] = useState('')
  const [requests, setRequests] = useState<FriendRequest[]>([])
  const [friends, setFriends] = useState<string[]>([])
  const [shares, setShares] = useState<CloudShare[]>([])
  const [syncEnabled, setSyncEnabled] = useState(false)
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('idle')
  const [syncMessage, setSyncMessage] = useState('')
  const [personalSyncEnabled, setPersonalSyncEnabled] = useState(false)
  const [personalSyncStatus, setPersonalSyncStatus] = useState<CloudSyncStatus>('idle')
  const [personalSyncMessage, setPersonalSyncMessage] = useState('')
  const [lastCollectionSync, setLastCollectionSync] = useState('')
  const [lastPersonalSync, setLastPersonalSync] = useState('')
  const [pendingCollectionChanges, setPendingCollectionChanges] = useState<number | null>(null)
  const [pendingChangesError, setPendingChangesError] = useState<string | null>(null)
  const [isOnline, setIsOnline] = useState(() => navigator.onLine)
  const [busy, setBusy] = useState(false)
  const [showSyncConsent, setShowSyncConsent] = useState(false)
  const [showPersonalSyncConsent, setShowPersonalSyncConsent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const refreshPendingChanges = useCallback(async () => {
    try {
      const changes = await collectionService.listSyncChanges()
      setPendingCollectionChanges(changes.length)
      setPendingChangesError(null)
    } catch (caught) {
      setPendingChangesError(caught instanceof Error ? caught.message : 'Não foi possível consultar a fila local.')
    }
  }, [])

  const loadAccountData = useCallback(async (account: User) => {
    if (!account.emailVerified) return
    try {
      const [code, incoming, accepted, ownShares] = await Promise.all([
        friendService.ensureInviteCode(account.uid),
        friendService.listIncomingRequests(account.uid),
        friendService.listFriends(account.uid),
        cloudShareService.listForOwner(account.uid),
      ])
      setMyInviteCode(code)
      setRequests(incoming)
      setFriends(accepted)
      setShares(ownShares)
    } catch (caught) {
      setError(messageFrom(caught))
    }
  }, [])

  const handleAuthUserChange = useCallback((nextUser: User | null) => {
    setUser(nextUser)
    onUserChange(nextUser)
    setSyncEnabled(nextUser
      ? localStorage.getItem(syncPreferenceKey(nextUser.uid)) === 'true'
      : false)
    setPersonalSyncEnabled(nextUser
      ? localStorage.getItem(personalSyncPreferenceKey(nextUser.uid)) === 'true'
      : false)
    setLastCollectionSync(nextUser ? localStorage.getItem(syncTimestampKey(nextUser.uid, 'collection')) ?? '' : '')
    setLastPersonalSync(nextUser ? localStorage.getItem(syncTimestampKey(nextUser.uid, 'personal')) ?? '' : '')
    setPendingCollectionChanges(nextUser ? null : 0)
    setPendingChangesError(null)
    setMyInviteCode('')
    setRequests([])
    setFriends([])
    setShares([])
    setSyncStatus('idle')
    setSyncMessage('')
    setPersonalSyncStatus('idle')
    setPersonalSyncMessage('')
    setAuthReady(true)
    setError(null)
    setMessage(null)
    if (nextUser?.emailVerified) void loadAccountData(nextUser)
    if (nextUser) void refreshPendingChanges()
  }, [loadAccountData, onUserChange, refreshPendingChanges])

  const handleAuthError = useCallback((caught: Error) => {
    setError(caught.message)
    setAuthReady(true)
  }, [])

  useEffect(() => accountService.subscribe(handleAuthUserChange, handleAuthError), [
    handleAuthError,
    handleAuthUserChange,
  ])

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  useEffect(() => {
    const handleStatus = (event: Event) => {
      const detail = (event as CustomEvent<{ scope?: string; status: CloudSyncStatus; message?: string; uid?: string }>).detail
      if (!detail) return
      if (detail.scope === 'personal') {
        setPersonalSyncStatus(detail.status)
        setPersonalSyncMessage(detail.message ?? '')
        if (detail.status === 'synced' && user && detail.uid === user.uid) {
          const savedAt = localStorage.getItem(syncTimestampKey(user.uid, 'personal')) ?? ''
          setLastPersonalSync(savedAt)
        }
      } else {
        setSyncStatus(detail.status)
        setSyncMessage(detail.message ?? '')
        if (detail.status === 'synced' && user && detail.uid === user.uid) {
          const savedAt = localStorage.getItem(syncTimestampKey(user.uid, 'collection')) ?? ''
          setLastCollectionSync(savedAt)
        }
        void refreshPendingChanges()
      }
    }
    const handleCollectionChange = () => { void refreshPendingChanges() }
    window.addEventListener('pokedex:cloud-sync-status', handleStatus)
    window.addEventListener('pokedex:collection-changed', handleCollectionChange)
    return () => {
      window.removeEventListener('pokedex:cloud-sync-status', handleStatus)
      window.removeEventListener('pokedex:collection-changed', handleCollectionChange)
    }
  }, [refreshPendingChanges, user])

  useEffect(() => {
    if (!user?.emailVerified) return
    const refresh = () => { void loadAccountData(user) }
    window.addEventListener('pokedex:shares-changed', refresh)
    return () => window.removeEventListener('pokedex:shares-changed', refresh)
  }, [loadAccountData, user])

  const run = async (operation: () => Promise<void>, successMessage?: string) => {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await operation()
      if (successMessage) setMessage(successMessage)
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  const refreshCommunity = async (account: User) => {
    await loadAccountData(account)
  }

  const handleSignUp = () => run(async () => {
    await accountService.createAccount(email, password)
    setPassword('')
  }, 'Conta criada. Verifique o email enviado antes de usar a nuvem ou os convites.')

  const handleSignIn = () => run(async () => {
    await accountService.signIn(email, password)
    setPassword('')
  }, 'Entrada realizada.')

  const handleResetPassword = () => run(
    () => accountService.sendPasswordReset(email),
    'Se o email estiver cadastrado, você receberá instruções para redefinir a senha.',
  )

  const handleSignOut = () => run(async () => {
    collectionSyncService.stop()
    await accountService.logOut()
  }, 'Você saiu da conta. A coleção local continua neste dispositivo.')

  const enableSync = () => {
    if (!user?.emailVerified) return
    localStorage.setItem(syncPreferenceKey(user.uid), 'true')
    localStorage.setItem('pokedex:cloud-sync:uid', user.uid)
    setSyncEnabled(true)
    setShowSyncConsent(false)
    window.dispatchEvent(new Event('pokedex:cloud-sync-consent-changed'))
  }

  const disableSync = () => {
    if (user) {
      localStorage.setItem(syncPreferenceKey(user.uid), 'false')
      if (localStorage.getItem('pokedex:cloud-sync:uid') === user.uid) {
        localStorage.removeItem('pokedex:cloud-sync:uid')
      }
    }
    setSyncEnabled(false)
    window.dispatchEvent(new Event('pokedex:cloud-sync-consent-changed'))
  }

  const enablePersonalSync = () => {
    if (!user?.emailVerified) return
    localStorage.setItem(personalSyncPreferenceKey(user.uid), 'true')
    localStorage.setItem('pokedex:personal-cloud-sync:uid', user.uid)
    setPersonalSyncEnabled(true)
    setShowPersonalSyncConsent(false)
    window.dispatchEvent(new Event('pokedex:cloud-sync-consent-changed'))
  }

  const disablePersonalSync = () => {
    if (user) {
      localStorage.setItem(personalSyncPreferenceKey(user.uid), 'false')
      if (localStorage.getItem('pokedex:personal-cloud-sync:uid') === user.uid) {
        localStorage.removeItem('pokedex:personal-cloud-sync:uid')
      }
    }
    setPersonalSyncEnabled(false)
    window.dispatchEvent(new Event('pokedex:cloud-sync-consent-changed'))
  }

  const handleInvite = () => {
    if (!user) return
    void run(async () => {
      await friendService.sendRequest(user.uid, inviteCode)
      setInviteCode('')
      await refreshCommunity(user)
    }, 'Pedido enviado.')
  }

  const handleRequest = (request: FriendRequest, accept: boolean) => {
    if (!user) return
    void run(async () => {
      await friendService.respondToRequest(user.uid, request.id, accept)
      await refreshCommunity(user)
    }, accept ? 'Amizade aceita.' : 'Pedido recusado.')
  }

  const copyInviteCode = () => {
    if (!navigator.clipboard?.writeText) {
      setError('A área de transferência não está disponível. Selecione e copie o código manualmente.')
      return
    }
    void run(() => navigator.clipboard.writeText(myInviteCode), 'Código copiado.')
  }

  const revokeShare = (shareId: string) => {
    if (!user) return
    void run(async () => {
      await cloudShareService.revoke(user.uid, shareId)
      await refreshCommunity(user)
    }, 'Link revogado.')
  }

  const copyShareLink = (shareId: string) => {
    if (!navigator.clipboard?.writeText) {
      setError('A área de transferência não está disponível para copiar o link.')
      return
    }
    void run(() => navigator.clipboard.writeText(cloudShareService.linkForShare(shareId)), 'Link copiado.')
  }

  return (
    <section className="profile-form-panel cloud-account-panel">
      <div className="profile-section-heading">
        <div><span className="eyebrow">CONTA E NUVEM</span><h2>Seus dados, sob seu controle</h2></div>
      </div>
      {!isFirebaseConfigured && (
        <p className="source-note" role="status">
          A conta online ainda não está configurada. O app e a coleção local continuam funcionando normalmente.
        </p>
      )}
      {isFirebaseConfigured && !user && (
        <>
          <IonInput
            type="email"
            label="Email da conta"
            autocomplete="email"
            value={email}
            onIonInput={(event) => setEmail(String(event.detail.value ?? ''))}
          />
          <IonInput
            type="password"
            label="Senha"
            autocomplete="current-password"
            value={password}
            onIonInput={(event) => setPassword(String(event.detail.value ?? ''))}
          />
          <div className="cloud-account-actions">
            <IonButton disabled={!authReady || busy || !email || !password} onClick={handleSignIn}>Entrar</IonButton>
            <IonButton fill="outline" disabled={!authReady || busy || !email || password.length < 6} onClick={handleSignUp}>
              Criar conta
            </IonButton>
          </div>
          <IonButton fill="clear" disabled={busy || !email} onClick={handleResetPassword}>Esqueci a senha</IonButton>
        </>
      )}
      {isFirebaseConfigured && user && (
        <>
          <div className="cloud-account-identity">
            <strong>{user.email ?? 'Conta CardDex'}</strong>
            <span>{user.emailVerified ? 'Email confirmado' : 'Email ainda não confirmado'}</span>
          </div>
          {!user.emailVerified && (
            <div className="cloud-account-actions">
              <IonButton fill="outline" disabled={busy} onClick={() => void run(
                () => accountService.resendVerification(user),
                'Novo email de confirmação enviado.',
              )}>Reenviar confirmação</IonButton>
              <IonButton fill="clear" disabled={busy} onClick={() => void run(async () => {
                const refreshed = await accountService.refreshUser(user)
                handleAuthUserChange(refreshed)
              }, 'Status da conta atualizado.')}>Já confirmei</IonButton>
            </div>
          )}
          <IonButton fill="clear" disabled={busy} onClick={handleSignOut}>Sair da conta</IonButton>
          {user.emailVerified && (
            <>
              <div className="cloud-sync-control">
                <IonCheckbox
                  checked={syncEnabled}
                  disabled={busy}
                  labelPlacement="end"
                  onIonChange={(event) => {
                    if (event.detail.checked) setShowSyncConsent(true)
                    else disableSync()
                  }}
                >
                  Sincronizar minha coleção com esta conta
                </IonCheckbox>
                <p className="source-note">
                  {syncEnabled
                    ? 'Ativa neste dispositivo. Desativar interrompe novas sincronizações; os dados já enviados permanecem na conta.'
                    : 'Desligada até você ativar. Nenhum dado da coleção é enviado antes do consentimento.'}
                </p>
                {syncEnabled && (
                  <>
                    <p className={syncStatus === 'error' ? 'form-error' : 'source-note'} role={syncStatus === 'error' ? 'alert' : 'status'}>
                      {syncStatus === 'syncing' && <IonSpinner name="dots" />}
                      {syncMessage || (syncStatus === 'idle' ? 'Aguardando sincronização.' : '')}
                    </p>
                    <div className="sync-health-details">
                      <span>Última sincronização: {formatSyncTime(lastCollectionSync)}</span>
                      <span>
                        Alterações pendentes na coleção: {pendingCollectionChanges === null ? 'consultando…' : pendingCollectionChanges}
                      </span>
                      {pendingChangesError && <span className="form-error">{pendingChangesError}</span>}
                    </div>
                    <details className="sync-health-details">
                      <summary>Diagnóstico da sincronização</summary>
                      <span>Conexão neste aparelho: {isOnline ? 'online' : 'offline'}</span>
                      <span>Estado do Firebase: {syncStatus}</span>
                      <span>Conta: {shortUid(user.uid)}</span>
                      <span>{syncMessage || 'Nenhuma tentativa de sincronização registrada nesta sessão.'}</span>
                      <span>Os erros mantêm as alterações locais na fila para nova tentativa.</span>
                    </details>
                    <IonButton
                      expand="block"
                      size="small"
                      fill="outline"
                      disabled={busy || syncStatus === 'syncing'}
                      onClick={() => void run(() => collectionSyncService.syncNow(), 'Sincronização concluída.')}
                    >
                      Sincronizar agora
                    </IonButton>
                  </>
                )}
              </div>
              <div className="cloud-sync-control">
                <IonCheckbox
                  checked={personalSyncEnabled}
                  disabled={busy}
                  labelPlacement="end"
                  onIonChange={(event) => {
                    if (event.detail.checked) setShowPersonalSyncConsent(true)
                    else disablePersonalSync()
                  }}
                >
                  Sincronizar perfil, até 1.000 favoritos e preferências
                </IonCheckbox>
                <p className="source-note">
                  {personalSyncEnabled
                    ? 'Ativa nesta conta. Fotos de perfil, capas e imagens personalizadas ainda ficam somente neste dispositivo.'
                    : 'Desligada até você autorizar. Os dados privados não são enviados antes da ativação.'}
                </p>
                {personalSyncEnabled && (
                  <>
                    <p className={personalSyncStatus === 'error' ? 'form-error' : 'source-note'} role={personalSyncStatus === 'error' ? 'alert' : 'status'}>
                      {personalSyncStatus === 'syncing' && <IonSpinner name="dots" />}
                      {personalSyncMessage || (personalSyncStatus === 'idle' ? 'Aguardando sincronização.' : '')}
                    </p>
                    <p className="sync-health-details">
                      Última sincronização: {formatSyncTime(lastPersonalSync)}
                    </p>
                    <IonButton
                      expand="block"
                      size="small"
                      fill="outline"
                      disabled={busy || personalSyncStatus === 'syncing'}
                      onClick={() => void run(
                        () => personalDataSyncService.syncNow(),
                        'Perfil, favoritos e preferências sincronizados.',
                      )}
                    >
                      Sincronizar dados pessoais
                    </IonButton>
                  </>
                )}
              </div>
              <div className="cloud-friends-panel">
                <h3>Adicionar amigos por convite</h3>
                <p className="source-note">Seu email não é pesquisável. Compartilhe este código apenas com pessoas que deseja adicionar.</p>
                {myInviteCode && (
                  <div className="cloud-invite-code">
                    <code>{myInviteCode}</code>
                    <IonButton size="small" fill="outline" onClick={copyInviteCode}>Copiar código</IonButton>
                  </div>
                )}
                <IonInput
                  label="Código de convite"
                  maxlength={32}
                  value={inviteCode}
                  onIonInput={(event) => setInviteCode(String(event.detail.value ?? ''))}
                />
                <IonButton fill="outline" disabled={busy || inviteCode.trim().length !== 32} onClick={handleInvite}>
                  Enviar pedido
                </IonButton>
                {requests.length > 0 && (
                  <IonList inset>
                    {requests.map((request) => (
                      <IonItem key={request.id}>
                        <span className="cloud-friend-label">Pedido de {shortUid(request.fromUid)}</span>
                        <IonButton size="small" onClick={() => handleRequest(request, true)}>Aceitar</IonButton>
                        <IonButton size="small" fill="clear" onClick={() => handleRequest(request, false)}>Recusar</IonButton>
                      </IonItem>
                    ))}
                  </IonList>
                )}
                <p className="source-note">Amigos aceitos: {friends.length}</p>
              </div>
              <div className="cloud-shares-panel">
                <h3>Links compartilhados</h3>
                {shares.length === 0
                  ? <p className="source-note">Links de perfil aparecerão aqui e poderão ser revogados.</p>
                  : shares.map((share) => (
                    <div className="cloud-share-row" key={share.id}>
                      <span>
                        {share.active ? 'Ativo' : 'Expirado/revogado'}
                        {' · vence em '}
                        {share.expiresAt.toLocaleDateString('pt-BR')}
                      </span>
                      {share.active && (
                        <div className="cloud-share-actions">
                          <IonButton size="small" fill="outline" disabled={busy} onClick={() => copyShareLink(share.id)}>Copiar</IonButton>
                          <IonButton size="small" fill="clear" disabled={busy} onClick={() => revokeShare(share.id)}>Revogar</IonButton>
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </>
          )}
        </>
      )}
      {busy && <p className="source-note" role="status"><IonSpinner name="dots" /> Processando...</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="success-note" role="status">{message}</p>}
      <IonAlert
        isOpen={showSyncConsent}
        header="Ativar sincronização da coleção?"
        message="A coleção será enviada à sua conta Firebase: nomes, idiomas, quantidades, conservação, acabamento, datas, valores pagos/moedas, local de armazenamento e observações. Somente sua conta poderá ler esses dados. A cópia local permanece neste dispositivo. Desativar não apaga o que já foi enviado."
        buttons={[
          { text: 'Cancelar', role: 'cancel', handler: () => setShowSyncConsent(false) },
          { text: 'Ativar e mesclar', handler: enableSync },
        ]}
        onDidDismiss={() => setShowSyncConsent(false)}
      />
      <IonAlert
        isOpen={showPersonalSyncConsent}
        header="Sincronizar dados pessoais?"
        message="O perfil (nome, nickname, biografia, Pokémon e carta favoritos, data de início e preferências de compartilhamento), favoritos e tema/idioma serão enviados ao Firestore da sua conta. Se já houver dados em ambos os lados, o perfil será combinado e os favoritos serão mesclados. Fotos de perfil/capa e arquivos de imagens personalizadas não serão enviados enquanto o armazenamento de arquivos não estiver configurado. Você pode desligar a sincronização a qualquer momento; desligar não apaga dados já enviados."
        buttons={[
          { text: 'Cancelar', role: 'cancel', handler: () => setShowPersonalSyncConsent(false) },
          { text: 'Ativar e mesclar', handler: enablePersonalSync },
        ]}
        onDidDismiss={() => setShowPersonalSyncConsent(false)}
      />
    </section>
  )
}
