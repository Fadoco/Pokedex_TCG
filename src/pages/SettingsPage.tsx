import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IonAlert,
  IonAccordion,
  IonAccordionGroup,
  IonButton,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonItem,
  IonLabel,
  IonList,
  IonModal,
  IonPage,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/react'
import { Capacitor } from '@capacitor/core'
import type { User } from 'firebase/auth'
import { useNavigate } from 'react-router-dom'
import { AccountCloudPanel } from '../components/AccountCloudPanel'
import { catalogLanguages, type CatalogLanguage } from '../interfaces/catalogLanguage'
import { cardCatalogService } from '../services/api/cardCatalogService'
import { collectionService } from '../services/collectionService'
import { adminService } from '../services/firebase/adminService'
import { fullBackupService, type FullBackupRestoreOptions } from '../services/fullBackupService'
import {
  checkForAndroidUpdate,
  downloadAndInstallAndroidUpdate,
  getCurrentAndroidVersion,
  openAndroidUpdateDownload,
  type AndroidUpdate,
} from '../services/update/androidUpdateService'
import { useAppStore } from '../store/appStore'

function updateErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível verificar atualizações.'
}

export function SettingsPage() {
  const [accountUser, setAccountUser] = useState<User | null>(null)
  const [dataMessage, setDataMessage] = useState<string | null>(null)
  const [dataError, setDataError] = useState<string | null>(null)
  const [androidUpdate, setAndroidUpdate] = useState<AndroidUpdate | null>(null)
  const [migrationRequired, setMigrationRequired] = useState(false)
  const [updateStatus, setUpdateStatus] = useState<string | null>(null)
  const [updateError, setUpdateError] = useState<string | null>(null)
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false)
  const [isDownloadingUpdate, setIsDownloadingUpdate] = useState(false)
  const [catalogStorageOpen, setCatalogStorageOpen] = useState(false)
  const [pendingCatalogRemoval, setPendingCatalogRemoval] = useState<CatalogLanguage | null>(null)
  const [catalogStorageMessage, setCatalogStorageMessage] = useState<string | null>(null)
  const [catalogStorageError, setCatalogStorageError] = useState<string | null>(null)
  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null)
  const [restoreOptions, setRestoreOptions] = useState<Required<FullBackupRestoreOptions>>({
    collection: true,
    profile: true,
    personalData: true,
    preferences: true,
    images: true,
  })
  const backupInput = useRef<HTMLInputElement>(null)
  const csvInput = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()
  const theme = useAppStore((state) => state.theme)
  const setTheme = useAppStore((state) => state.setTheme)
  const catalogLanguage = useAppStore((state) => state.catalogLanguage)
  const setCatalogLanguage = useAppStore((state) => state.setCatalogLanguage)
  const navigate = useNavigate()
  const isAndroidNative = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
  const currentAndroidVersion = getCurrentAndroidVersion()
  const collectionQuery = useQuery({
    queryKey: ['user-collection'],
    queryFn: () => collectionService.list(),
  })
  const catalogStorageQuery = useQuery({
    queryKey: ['catalog-storage'],
    queryFn: async () => {
      const summaries: Array<(typeof catalogLanguages)[number] & { cardCount: number; setCount: number }> = []
      for (const language of catalogLanguages) {
        summaries.push({
          ...language,
          ...(await cardCatalogService.getCatalogStorageSummary(language.code)),
        })
      }
      return summaries
    },
    enabled: catalogStorageOpen,
    staleTime: 60_000,
  })
  const removeCatalogMutation = useMutation({
    mutationFn: (language: CatalogLanguage) => cardCatalogService.removeLocalCatalog(language),
    onSuccess: async (_, language) => {
      await queryClient.invalidateQueries()
      setPendingCatalogRemoval(null)
      setCatalogStorageMessage(
        `Catálogo ${catalogLanguages.find((entry) => entry.code === language)?.name ?? language} removido. Sua coleção e seus dados pessoais foram preservados.`,
      )
    },
    onError: (error: Error) => setCatalogStorageError(error.message),
  })
  const adminRoleQuery = useQuery({
    queryKey: ['admin-role', accountUser?.uid],
    queryFn: () => {
      if (!accountUser?.uid) throw new Error('Entre com uma conta confirmada.')
      return adminService.getRole(accountUser.uid)
    },
    enabled: Boolean(accountUser?.emailVerified),
  })

  const downloadFile = (name: string, content: string, type: string) => {
    const url = URL.createObjectURL(new Blob([content], { type }))
    downloadUrl(name, url)
  }

  const downloadBlob = (name: string, blob: Blob) => {
    const url = URL.createObjectURL(blob)
    downloadUrl(name, url)
  }

  const downloadUrl = (name: string, url: string) => {
    const link = document.createElement('a')
    link.href = url
    link.download = name
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const exportCsv = async () => {
    setDataMessage(null)
    setDataError(null)
    try {
      downloadFile('carddex-colecao.csv', `\uFEFF${await collectionService.exportCsv()}`, 'text/csv;charset=utf-8')
      setDataMessage('CSV exportado.')
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Falha ao exportar CSV')
    }
  }

  const exportInsuranceReport = async () => {
    setDataMessage(null)
    setDataError(null)
    try {
      const report = await collectionService.createInsuranceReport()
      downloadFile('carddex-inventario.html', report, 'text/html;charset=utf-8')
      setDataMessage('Inventário HTML exportado. As miniaturas podem precisar de internet para carregar.')
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Falha ao gerar o inventário')
    }
  }

  const importCsvFile = async (file?: File) => {
    if (!file) return
    setDataMessage(null)
    setDataError(null)
    try {
      if (!file.name.toLocaleLowerCase().endsWith('.csv')) throw new Error('Selecione um arquivo .csv exportado pelo CardDex')
      if (file.size > 10 * 1024 * 1024) throw new Error('O arquivo CSV deve ter no máximo 10 MB')
      const result = await collectionService.importCsv(await file.text())
      await queryClient.invalidateQueries()
      setDataMessage(`Importação concluída: ${result.added} adicionada(s); ${result.skippedExisting} já existia(m) e foi(ram) preservada(s).`)
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Falha ao importar CSV')
    } finally {
      if (csvInput.current) csvInput.current.value = ''
    }
  }

  const exportBackup = async () => {
    setDataMessage(null)
    setDataError(null)
    try {
      const backup = await fullBackupService.export()
      downloadBlob('carddex-backup.zip', backup)
      setDataMessage('Backup completo exportado. Guarde o arquivo em um local seguro.')
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Falha ao criar backup')
    }
  }

  const restoreBackup = async (file: File, options: FullBackupRestoreOptions) => {
    setDataMessage(null)
    setDataError(null)
    try {
      const result = await fullBackupService.restore(file, options)
      await queryClient.invalidateQueries()
      setDataMessage(result.fullBackup
        ? `Backup restaurado: ${result.itemCount} carta(s) da coleção. As seções selecionadas foram aplicadas e os dados pessoais foram mesclados.`
        : `${result.itemCount} carta(s) restaurada(s) do backup JSON antigo. Os registros existentes foram preservados.`)
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Falha ao restaurar backup')
    } finally {
      if (backupInput.current) backupInput.current.value = ''
    }
  }

  const selectBackupFile = async (file?: File) => {
    if (!file) return
    setDataMessage(null)
    setDataError(null)
    try {
      const header = new Uint8Array(await file.slice(0, 2).arrayBuffer())
      if (header[0] !== 0x50 || header[1] !== 0x4b) {
        void restoreBackup(file, {})
        return
      }
      setRestoreOptions({
        collection: true,
        profile: true,
        personalData: true,
        preferences: true,
        images: true,
      })
      setPendingRestoreFile(file)
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Falha ao ler o arquivo de backup')
      if (backupInput.current) backupInput.current.value = ''
    }
  }

  const checkAndroidUpdate = async () => {
    setIsCheckingUpdate(true)
    setAndroidUpdate(null)
    setMigrationRequired(false)
    setUpdateStatus(null)
    setUpdateError(null)
    try {
      const result = await checkForAndroidUpdate()
      if (result.status === 'available' || result.status === 'migration-required') {
        setAndroidUpdate(result.update)
        if (result.status === 'migration-required') {
          setMigrationRequired(true)
          setUpdateStatus('Esta build de teste precisa migrar uma vez para o APK oficial. Antes, faça backup da coleção. Será necessário desinstalar a build de teste; perfil, favoritos e mídias locais não estão nesse backup e precisarão ser refeitos.')
        }
      } else {
        setUpdateStatus(result.status === 'no-release'
          ? 'Ainda não há uma versão Android publicada.'
          : 'O aplicativo já está atualizado.')
      }
    } catch (error) {
      setUpdateError(updateErrorMessage(error))
    } finally {
      setIsCheckingUpdate(false)
    }
  }

  const downloadAndroidUpdate = async () => {
    if (!androidUpdate) return
    setUpdateError(null)
    setIsDownloadingUpdate(true)
    try {
      if (migrationRequired) {
        await openAndroidUpdateDownload(androidUpdate)
        setUpdateStatus('O APK abriu no navegador. Depois de fazer backup e desinstalar a build de teste, abra o arquivo e confirme a instalação.')
      } else {
        setUpdateStatus('Baixando o APK oficial no aparelho...')
        await downloadAndInstallAndroidUpdate(androidUpdate)
        setUpdateStatus('O instalador do Android foi aberto. Confirme a instalação na tela do sistema.')
      }
    } catch (error) {
      setUpdateError(updateErrorMessage(error))
    } finally {
      setIsDownloadingUpdate(false)
    }
  }

  return (
    <IonPage>
      <IonHeader><IonToolbar><IonTitle>Configurações</IonTitle></IonToolbar></IonHeader>
      <IonContent className="ion-padding">
        <h1 className="visually-hidden">Configurações</h1>
        <IonAccordionGroup onIonChange={(event) => {
          const value = event.detail.value
          setCatalogStorageOpen(value === 'offline-catalog'
            || (Array.isArray(value) && value.includes('offline-catalog')))
        }}>
          <IonAccordion value="preferences">
            <IonItem slot="header">
              <IonLabel className="ion-text-wrap">Preferências do aplicativo</IonLabel>
            </IonItem>
            <div slot="content" className="settings-accordion-content">
              <IonList inset>
                <IonItem>
                  <IonSelect
                    label="Idioma inicial do scanner"
                    interface="popover"
                    value={catalogLanguage}
                    onIonChange={(event) => {
                      const language = event.detail.value
                      if (catalogLanguages.some((entry) => entry.code === language)) setCatalogLanguage(language)
                    }}
                  >
                    {catalogLanguages.map((language) => (
                      <IonSelectOption key={language.code} value={language.code}>{language.name}</IonSelectOption>
                    ))}
                  </IonSelect>
                </IonItem>
                <IonItem>
                  <IonSelect
                    label="Tema"
                    value={theme}
                    onIonChange={(event) => setTheme(event.detail.value)}
                  >
                    <IonSelectOption value="dark">Escuro</IonSelectOption>
                    <IonSelectOption value="light">Claro</IonSelectOption>
                  </IonSelect>
                </IonItem>
              </IonList>
              <IonButton expand="block" fill="outline" onClick={() => navigate('/compare')}>Abrir comparador de cartas</IonButton>
            </div>
          </IonAccordion>

          {isAndroidNative && (
            <IonAccordion value="updates">
              <IonItem slot="header">
                <IonLabel className="ion-text-wrap">Atualizações do app</IonLabel>
              </IonItem>
              <div slot="content" className="settings-accordion-content">
                <p className="source-note">O CardDex verifica novas versões publicadas no GitHub e baixa o APK oficial no aparelho. O Android sempre pedirá confirmação para instalar.</p>
                <p className="source-note" role="status">
                  Versão instalada: {currentAndroidVersion.versionName} (código {currentAndroidVersion.versionCode}).
                </p>
                <IonButton
                  expand="block"
                  fill="outline"
                  disabled={isCheckingUpdate || isDownloadingUpdate}
                  onClick={() => void checkAndroidUpdate()}
                >
                  {isCheckingUpdate ? 'Verificando...' : 'Verificar atualizações'}
                </IonButton>
                {androidUpdate && (
                  <>
                    <p className="success-note">
                      {androidUpdate.versionName} (código {androidUpdate.versionCode}) está disponível.
                    </p>
                    <IonButton
                      expand="block"
                      disabled={isDownloadingUpdate}
                      onClick={() => void downloadAndroidUpdate()}
                    >
                      {isDownloadingUpdate
                        ? 'Baixando atualização...'
                        : migrationRequired ? 'Baixar APK oficial para migração' : 'Baixar e instalar atualização'}
                    </IonButton>
                  </>
                )}
                {updateStatus && <p className="source-note" role="status">{updateStatus}</p>}
                {updateError && <p className="form-error" role="alert">{updateError}</p>}
              </div>
            </IonAccordion>
          )}

          <IonAccordion value="offline-catalog">
            <IonItem slot="header">
              <IonLabel className="ion-text-wrap">Catálogos offline e armazenamento</IonLabel>
            </IonItem>
            <div slot="content" className="settings-accordion-content">
              <p className="source-note">
                Veja os idiomas e expansões baixados. Remover um idioma apaga apenas o catálogo offline correspondente; sua coleção, favoritos e fotos ficam preservados.
              </p>
              {catalogStorageQuery.isLoading ? (
                <div className="loading-state"><IonSpinner name="crescent" /><span>Consultando catálogos locais...</span></div>
              ) : catalogStorageQuery.isError ? (
                <>
                  <p className="form-error" role="alert">{catalogStorageQuery.error.message}</p>
                  <IonButton fill="outline" onClick={() => void catalogStorageQuery.refetch()}>Tentar novamente</IonButton>
                </>
              ) : (
                <IonList inset>
                  {(catalogStorageQuery.data ?? []).map((entry) => (
                    <IonItem key={entry.code}>
                      <IonLabel className="ion-text-wrap">
                        <h3>{entry.name}</h3>
                        <p>{entry.cardCount.toLocaleString('pt-BR')} cartas · {entry.setCount.toLocaleString('pt-BR')} expansões</p>
                      </IonLabel>
                      {entry.cardCount > 0 && (
                        <IonButton
                          slot="end"
                          fill="clear"
                          color="danger"
                          disabled={removeCatalogMutation.isPending}
                          onClick={() => {
                            setCatalogStorageError(null)
                            setCatalogStorageMessage(null)
                            setPendingCatalogRemoval(entry.code)
                          }}
                        >
                          Remover
                        </IonButton>
                      )}
                    </IonItem>
                  ))}
                </IonList>
              )}
              {removeCatalogMutation.isPending && (
                <p className="source-note" role="status">Removendo o catálogo offline...</p>
              )}
              {catalogStorageMessage && <p className="success-note" role="status">{catalogStorageMessage}</p>}
              {catalogStorageError && <p className="form-error" role="alert">{catalogStorageError}</p>}
            </div>
          </IonAccordion>

          <IonAccordion value="data">
            <IonItem slot="header">
              <IonLabel className="ion-text-wrap">Dados do aplicativo e backups</IonLabel>
            </IonItem>
            <div slot="content" className="settings-accordion-content">
              <p className="source-note">O backup ZIP inclui coleção, perfil, dados pessoais de cartas, preferências e imagens locais. Ao restaurar, escolha as seções desejadas; todas vêm selecionadas por padrão. Backups JSON v1 continuam compatíveis e incluem apenas a coleção. Guarde o arquivo em local seguro; ele não é criptografado.</p>
              <p className="source-note">A importação CSV adiciona cartas novas e preserva as cartas que já existem no dispositivo. Use o CSV exportado pelo CardDex.</p>
              <p className="source-note">O inventário para seguro lista as quantidades e os detalhes registrados, sem estimar valor de mercado. As miniaturas são carregadas dos endereços do catálogo.</p>
              <div className="settings-data-actions">
                <IonButton fill="outline" onClick={() => void exportBackup()}>Criar backup</IonButton>
                <IonButton fill="outline" onClick={() => backupInput.current?.click()}>Restaurar backup</IonButton>
                <IonButton fill="outline" disabled={collectionQuery.isLoading || !collectionQuery.data?.length} onClick={() => void exportCsv()}>Exportar CSV</IonButton>
                <IonButton fill="outline" disabled={collectionQuery.isLoading || !collectionQuery.data?.length} onClick={() => void exportInsuranceReport()}>Exportar inventário HTML</IonButton>
                <IonButton fill="outline" onClick={() => csvInput.current?.click()}>Importar CSV</IonButton>
                <input
                  ref={backupInput}
                  className="hidden-input"
                  type="file"
                  accept="application/zip,.zip,application/json,.json"
                  onChange={(event) => void selectBackupFile(event.currentTarget.files?.[0])}
                />
                <input
                  ref={csvInput}
                  className="hidden-input"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(event) => void importCsvFile(event.currentTarget.files?.[0])}
                />
              </div>
              {collectionQuery.isError && <p className="form-error" role="alert">{collectionQuery.error.message}</p>}
              {dataMessage && <p className="success-note" role="status">{dataMessage}</p>}
              {dataError && <p className="form-error" role="alert">{dataError}</p>}
            </div>
          </IonAccordion>

          <IonAccordion value="account">
            <IonItem slot="header">
              <IonLabel className="ion-text-wrap">Conta, nuvem e amigos</IonLabel>
            </IonItem>
            <div slot="content" className="settings-accordion-content">
              <AccountCloudPanel onUserChange={setAccountUser} />
              {adminRoleQuery.data?.active && (
                <IonButton expand="block" fill="outline" onClick={() => navigate('/admin')}>Painel administrativo</IonButton>
              )}
              {adminRoleQuery.isError && <p className="source-note" role="status">Não foi possível verificar se esta conta tem acesso administrativo.</p>}
            </div>
          </IonAccordion>
        </IonAccordionGroup>
        <IonAlert
          isOpen={pendingCatalogRemoval !== null}
          header="Remover catálogo offline?"
          message="As cartas baixadas deste idioma serão apagadas deste dispositivo. Sua coleção pessoal e os dados sincronizados não serão removidos."
          buttons={[
            { text: 'Cancelar', role: 'cancel', handler: () => setPendingCatalogRemoval(null) },
            {
              text: 'Remover catálogo',
              role: 'destructive',
              handler: () => {
                if (pendingCatalogRemoval) removeCatalogMutation.mutate(pendingCatalogRemoval)
              },
            },
          ]}
          onDidDismiss={() => setPendingCatalogRemoval(null)}
        />
        <IonModal
          isOpen={pendingRestoreFile !== null}
          onDidDismiss={() => {
            setPendingRestoreFile(null)
            if (backupInput.current) backupInput.current.value = ''
          }}
        >
          <IonHeader><IonToolbar><IonTitle>Escolher o que restaurar</IonTitle></IonToolbar></IonHeader>
          <IonContent className="ion-padding">
            <p className="source-note">Selecione as seções para restaurar. O arquivo inteiro será validado antes de qualquer alteração.</p>
            <IonList>
              <IonItem>
                <IonCheckbox checked={restoreOptions.collection} onIonChange={(event) => {
                  setRestoreOptions((current) => ({ ...current, collection: event.detail.checked }))
                }}>Coleção</IonCheckbox>
              </IonItem>
              <IonItem>
                <IonCheckbox checked={restoreOptions.profile} onIonChange={(event) => {
                  setRestoreOptions((current) => ({ ...current, profile: event.detail.checked }))
                }}>Perfil</IonCheckbox>
              </IonItem>
              <IonItem>
                <IonCheckbox checked={restoreOptions.personalData} onIonChange={(event) => {
                  setRestoreOptions((current) => ({ ...current, personalData: event.detail.checked }))
                }}>Favoritos, lista de desejos, trocas, comparações, decks e metas</IonCheckbox>
              </IonItem>
              <IonItem>
                <IonCheckbox checked={restoreOptions.preferences} onIonChange={(event) => {
                  setRestoreOptions((current) => ({ ...current, preferences: event.detail.checked }))
                }}>Preferências</IonCheckbox>
              </IonItem>
              <IonItem>
                <IonCheckbox checked={restoreOptions.images} onIonChange={(event) => {
                  setRestoreOptions((current) => ({ ...current, images: event.detail.checked }))
                }}>Imagens do perfil e das cartas</IonCheckbox>
              </IonItem>
            </IonList>
            <div className="settings-data-actions">
              <IonButton fill="outline" onClick={() => setPendingRestoreFile(null)}>Cancelar</IonButton>
              <IonButton
                onClick={() => {
                  const file = pendingRestoreFile
                  setPendingRestoreFile(null)
                  if (file) void restoreBackup(file, restoreOptions)
                }}
              >
                Restaurar selecionados
              </IonButton>
            </div>
          </IonContent>
        </IonModal>
      </IonContent>
    </IonPage>
  )
}
