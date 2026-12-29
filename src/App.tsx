import { useEffect, useState } from 'react'
import { IonApp, IonLoading, setupIonicReact } from '@ionic/react'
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
          ? <div className="database-error">{databaseError}</div>
          : databaseReady && <AppRoutes />}
      </AppProviders>
    </IonApp>
  )
}

export default App
