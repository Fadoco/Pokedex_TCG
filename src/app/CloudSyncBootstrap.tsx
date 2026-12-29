import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { CloudSyncStatus } from '../services/firebase/collectionSyncService'

const syncPreferenceKey = (uid: string) => `pokedex:cloud-sync:enabled:${uid}`

export function CloudSyncBootstrap({ databaseReady }: { databaseReady: boolean }) {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!databaseReady) return
    const uid = localStorage.getItem('pokedex:cloud-sync:uid')
    if (!uid || localStorage.getItem(syncPreferenceKey(uid)) !== 'true') return

    let active = true
    let currentUid: string | null = null
    let unsubscribe: () => void = () => {}
    let stopSync: () => void = () => {}
    let generation = 0
    const report = (status: CloudSyncStatus, message?: string) => {
      if (status === 'error') console.error('CardDex cloud sync:', message)
      window.dispatchEvent(new CustomEvent('pokedex:cloud-sync-status', { detail: { status, message } }))
    }

    void import('../services/firebase/firebaseClient').then(({ accountService }) => {
      if (!active) return
      unsubscribe = accountService.subscribe((user) => {
        if (!user || user.uid !== uid || !user.emailVerified) {
          stopSync()
          currentUid = null
          return
        }
        if (currentUid === user.uid) return
        stopSync()
        currentUid = user.uid
        const requestGeneration = ++generation
        void import('../services/firebase/collectionSyncService').then(({ collectionSyncService }) => {
          if (!active || requestGeneration !== generation || currentUid !== user.uid) return
          collectionSyncService.start(user.uid, report, () => {
            void queryClient.invalidateQueries({ queryKey: ['user-collection'] })
          })
          stopSync = () => collectionSyncService.stop()
        }).catch((error: unknown) => {
          report('error', error instanceof Error ? error.message : 'Falha ao carregar a sincronização.')
        })
      }, (error) => report('error', error.message))
    }).catch((error: unknown) => {
      report('error', error instanceof Error ? error.message : 'Falha ao carregar a conta.')
    })

    return () => {
      active = false
      generation += 1
      unsubscribe()
      stopSync()
    }
  }, [databaseReady, queryClient])

  return null
}
