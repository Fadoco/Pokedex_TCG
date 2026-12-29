import { useEffect, useState } from 'react'
import { IonAlert, IonToast } from '@ionic/react'
import { Capacitor } from '@capacitor/core'
import {
  checkForAndroidUpdate,
  openAndroidUpdateDownload,
  type AndroidUpdate,
} from '../services/update/androidUpdateService'

const automaticCheckInterval = 6 * 60 * 60 * 1000

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível verificar atualizações.'
}

export function AndroidUpdateNotice() {
  const [update, setUpdate] = useState<AndroidUpdate | null>(null)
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
        if (active && result.status === 'available') setUpdate(result.update)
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
    if (!update) return
    try {
      await openAndroidUpdateDownload(update)
      setUpdate(null)
    } catch (caught) {
      setError(errorMessage(caught))
      setUpdate(null)
    }
  }

  return (
    <>
      <IonAlert
        isOpen={Boolean(update)}
        header="Atualização disponível"
        message={update ? `${update.versionName}. O link abre no navegador. Depois de baixar, abra o APK e confirme a instalação no Android.` : ''}
        buttons={[
          { text: 'Agora não', role: 'cancel' },
          { text: 'Baixar', handler: () => { void downloadUpdate() } },
        ]}
        onDidDismiss={() => setUpdate(null)}
      />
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
