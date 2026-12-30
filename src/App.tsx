import { useCallback, useEffect, useState } from 'react'
import { IonApp, IonButton, IonLoading, setupIonicReact } from '@ionic/react'
import '@ionic/react/css/core.css'
import '@ionic/react/css/normalize.css'
import '@ionic/react/css/structure.css'
import '@ionic/react/css/typography.css'
import '@ionic/react/css/padding.css'
import '@ionic/react/css/float-elements.css'
import '@ionic/react/css/text-alignment.css'
import '@ionic/react/css/flex-utils.css'
import '@ionic/react/css/display.css'
import { AppProviders } from './app/AppProviders'
import { CloudSyncBootstrap } from './app/CloudSyncBootstrap'
import { AppRoutes } from './app/routes'
import { AndroidUpdateNotice } from './components/AndroidUpdateNotice'
import { databaseService } from './database/databaseService'
import { useAppStore } from './store/appStore'
import './App.css'

setupIonicReact()

function App() {
  const [databaseError, setDatabaseError] = useState<string | null>(null)
  const theme = useAppStore((state) => state.theme)
  const databaseReady = useAppStore((state) => state.databaseReady)
  const setDatabaseReady = useAppStore((state) => state.setDatabaseReady)

  const initializeDatabase = useCallback(() => databaseService.initialize()
    .then(() => setDatabaseReady(true))
    .catch((error: unknown) => {
      setDatabaseError(error instanceof Error ? error.message : 'Falha ao inicializar o banco local')
    }), [setDatabaseReady])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  useEffect(() => {
    databaseService
      .initialize()
      .then(() => setDatabaseReady(true))
      .catch((error: unknown) => {
        setDatabaseError(error instanceof Error ? error.message : 'Falha ao inicializar o banco local')
      })
  }, [setDatabaseReady])

  return (
    <IonApp>
      <AppProviders>
        <CloudSyncBootstrap databaseReady={databaseReady} />
        <IonLoading isOpen={!databaseError && !databaseReady} message="Preparando banco local..." />
        {databaseReady && <AndroidUpdateNotice />}
        {databaseError
          ? (
            <div className="database-error">
              <div role="alert" aria-live="assertive" className="database-error-card">
                <h1>Não foi possível abrir os dados locais</h1>
                <p>{databaseError}</p>
                <IonButton onClick={() => {
                  setDatabaseError(null)
                  void initializeDatabase()
                }}>
                  Tentar novamente
                </IonButton>
              </div>
            </div>
          )
          : databaseReady && <AppRoutes />}
      </AppProviders>
    </IonApp>
  )
}

export default App
