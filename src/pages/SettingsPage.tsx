import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IonAccordion,
  IonAccordionGroup,
  IonButton,
  IonContent,
  IonHeader,
  IonItem,
  IonLabel,
  IonList,
  IonPage,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
} from '@ionic/react'
import { Capacitor } from '@capacitor/core'
import type { User } from 'firebase/auth'
import { useNavigate } from 'react-router-dom'
import { AccountCloudPanel } from '../components/AccountCloudPanel'
import { catalogLanguages } from '../interfaces/catalogLanguage'
import { collectionService } from '../services/collectionService'
import { adminService } from '../services/firebase/adminService'
import { fullBackupService } from '../services/fullBackupService'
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
  const backupInput = useRef<HTMLInputElement>(null)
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

  const restoreBackup = async (file?: File) => {
    if (!file) return
    setDataMessage(null)
    setDataError(null)
    try {
      const result = await fullBackupService.restore(file)
      await queryClient.invalidateQueries()
      setDataMessage(result.fullBackup
        ? `Backup completo restaurado: ${result.itemCount} carta(s). A coleção foi mesclada; perfil, favoritos, preferências e imagens foram atualizados.`
        : `${result.itemCount} carta(s) restaurada(s) do backup JSON antigo. Os registros existentes foram preservados.`)
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Falha ao restaurar backup')
    } finally {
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
        <IonAccordionGroup>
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

          <IonAccordion value="data">
            <IonItem slot="header">
              <IonLabel className="ion-text-wrap">Dados do aplicativo e backups</IonLabel>
            </IonItem>
            <div slot="content" className="settings-accordion-content">
              <p className="source-note">O backup ZIP inclui coleção, perfil, favoritos, preferências e imagens locais. Backups JSON v1 continuam compatíveis e restauram apenas a coleção. Guarde o arquivo em local seguro; ele não é criptografado.</p>
              <div className="settings-data-actions">
                <IonButton fill="outline" onClick={() => void exportBackup()}>Criar backup</IonButton>
                <IonButton fill="outline" onClick={() => backupInput.current?.click()}>Restaurar backup</IonButton>
                <IonButton fill="outline" disabled={collectionQuery.isLoading || !collectionQuery.data?.length} onClick={() => void exportCsv()}>Exportar CSV</IonButton>
                <input
                  ref={backupInput}
                  className="hidden-input"
                  type="file"
                  accept="application/zip,.zip,application/json,.json"
                  onChange={(event) => void restoreBackup(event.currentTarget.files?.[0])}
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
      </IonContent>
    </IonPage>
  )
}
