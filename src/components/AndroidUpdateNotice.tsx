import { useEffect, useState } from 'react'
import { IonButton, IonIcon, IonModal, IonToast } from '@ionic/react'
import { closeOutline, downloadOutline, sparklesOutline } from 'ionicons/icons'
import { Capacitor } from '@capacitor/core'
import {
  checkForAndroidUpdate,
  downloadAndInstallAndroidUpdate,
  openAndroidUpdateDownload,
  type AndroidUpdate,
} from '../services/update/androidUpdateService'

const automaticCheckInterval = 6 * 60 * 60 * 1000
const previewUpdate: AndroidUpdate = {
  versionCode: 1007,
  versionName: 'CardDex 1.0.7',
  downloadUrl: 'https://github.com/Fadoco/Pokedex_TCG/releases/latest',
  sha256: 'a'.repeat(64),
}
const isPreview = import.meta.env.DEV
  && new URLSearchParams(window.location.search).has('previewUpdate')

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível verificar atualizações.'
}

export function AndroidUpdateNotice() {
  const [update, setUpdate] = useState<AndroidUpdate | null>(isPreview ? previewUpdate : null)
  const [migrationRequired, setMigrationRequired] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return
    let active = true
    let lastCheckAt = 0

    const check = async () => {
      if (Date.now() - lastCheckAt < automaticCheckInterval) return
      lastCheckAt = Date.now()
      try {
        const result = await checkForAndroidUpdate()
        if (!active) return
        if (result.status === 'available') {
          setUpdate(result.update)
          setMigrationRequired(false)
        } else if (result.status === 'migration-required') {
          setUpdate(result.update)
          setMigrationRequired(true)
        }
      } catch (caught) {
        if (active) setError(errorMessage(caught))
      }
    }

    void check()
    const intervalId = window.setInterval(() => { void check() }, automaticCheckInterval)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void check()
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      active = false
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [])

  const downloadUpdate = async () => {
    if (!update || isDownloading) return
    if (isPreview) {
      setUpdate(null)
      return
    }
    setIsDownloading(true)
    setError(null)
    try {
      if (migrationRequired) {
        await openAndroidUpdateDownload(update)
      } else {
        await downloadAndInstallAndroidUpdate(update)
      }
      setUpdate(null)
      setMigrationRequired(false)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setIsDownloading(false)
    }
  }

  const dismissUpdate = () => {
    if (isDownloading) return
    setUpdate(null)
    setMigrationRequired(false)
  }

  return (
    <>
      <IonModal
        className="android-update-modal"
        isOpen={Boolean(update)}
        backdropDismiss={false}
        onDidDismiss={dismissUpdate}
      >
        {update && (
          <section className="android-update-card" aria-labelledby="android-update-title">
            <button
              className="android-update-close"
              type="button"
              aria-label="Fechar aviso de atualização"
              disabled={isDownloading}
              onClick={dismissUpdate}
            >
              <IonIcon icon={closeOutline} aria-hidden="true" />
            </button>

            <div className="android-update-art" aria-hidden="true">
              <div className="android-update-orbit android-update-orbit-one" />
              <div className="android-update-orbit android-update-orbit-two" />
              <div className="android-update-ball">
                <span />
              </div>
              <IonIcon className="android-update-sparkle" icon={sparklesOutline} />
            </div>

            <p className="android-update-eyebrow">NOVIDADE PARA TREINADORES</p>
            <h2 id="android-update-title">
              {migrationRequired ? 'Sua jornada oficial começa agora!' : 'Uma nova aventura chegou!'}
            </h2>
            <p className="android-update-description">
              {migrationRequired
                ? 'A primeira versão oficial do CardDex está pronta. Faça a transição da versão de teste com cuidado para proteger sua coleção.'
                : 'Treinador, uma nova versão do CardDex chegou! Atualize seu álbum e continue descobrindo cartas para sua coleção.'}
            </p>

            <div className="android-update-version">
              <span className="android-update-version-icon">
                <IonIcon icon={sparklesOutline} aria-hidden="true" />
              </span>
              <span>
                <small>NOVA VERSÃO</small>
                <strong>{update.versionName}</strong>
              </span>
              <span className="android-update-ready">PRONTA</span>
            </div>

            {migrationRequired ? (
              <div className="android-update-warning" role="note">
                <strong>Antes de instalar</strong>
                <span>
                  Exporte o backup da coleção e desinstale a versão de teste. A desinstalação apaga fotos,
                  perfil e outros dados que só estejam salvos neste aparelho.
                </span>
              </div>
            ) : (
              <p className="android-update-preserve">
                Ao atualizar por cima, seus dados locais permanecem no aparelho.
              </p>
            )}

            <IonButton
              className="android-update-download"
              expand="block"
              disabled={isDownloading}
              onClick={() => { void downloadUpdate() }}
            >
              <IonIcon slot="start" icon={downloadOutline} aria-hidden="true" />
              {isDownloading ? 'Preparando atualização...' : migrationRequired ? 'Baixar APK para migração' : 'Baixar e instalar'}
            </IonButton>
            <IonButton
              className="android-update-later"
              fill="clear"
              expand="block"
              disabled={isDownloading}
              onClick={dismissUpdate}
            >
              Agora não
            </IonButton>
            <p className="android-update-footnote">
              {migrationRequired
                ? 'Esta migração abre o APK fora do app para que ele continue disponível após desinstalar a build de teste.'
                : 'O CardDex baixa o APK oficial e abre o instalador do Android. Confirme a instalação na tela do sistema.'}
            </p>
          </section>
        )}
      </IonModal>
      <IonToast
        isOpen={Boolean(error)}
        message={error ?? ''}
        duration={6000}
        buttons={[{ text: 'Fechar', role: 'cancel' }]}
        onDidDismiss={() => setError(null)}
      />
    </>
  )
}
