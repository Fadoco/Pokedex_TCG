import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { User } from 'firebase/auth'
import type { CloudSyncStatus } from '../services/firebase/collectionSyncService'

const collectionSyncPreferenceKey = (uid: string) => `pokedex:cloud-sync:enabled:${uid}`
const personalSyncPreferenceKey = (uid: string) => `pokedex:cloud-data-sync:enabled:${uid}`

export function CloudSyncBootstrap({ databaseReady }: { databaseReady: boolean }) {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!databaseReady) return

    let active = true
    let user: User | null = null
    let generation = 0
    let stopServices: () => void = () => {}
    let unsubscribe = () => {}

    const report = (scope: 'collection' | 'personal', status: CloudSyncStatus, message?: string) => {
      if (status === 'error') console.error(`CardDex ${scope} cloud sync:`, message)
      window.dispatchEvent(new CustomEvent('pokedex:cloud-sync-status', {
        detail: { scope, status, message },
      }))
    }

    const updateServices = async () => {
      stopServices()
      stopServices = () => {}
      const requestGeneration = ++generation
      const account = user
      if (!account?.emailVerified) return
      const runCollection = localStorage.getItem(collectionSyncPreferenceKey(account.uid)) === 'true'
        && localStorage.getItem('pokedex:cloud-sync:uid') === account.uid
      const runPersonal = localStorage.getItem(personalSyncPreferenceKey(account.uid)) === 'true'
        && localStorage.getItem('pokedex:personal-cloud-sync:uid') === account.uid
      if (!runCollection && !runPersonal) return

      try {
        const services = await Promise.all([
          runCollection ? import('../services/firebase/collectionSyncService') : Promise.resolve(null),
          runPersonal ? import('../services/firebase/personalDataSyncService') : Promise.resolve(null),
        ])
        if (!active || requestGeneration !== generation || user?.uid !== account.uid) return
        const stop: Array<() => void> = []
        if (services[0]) {
          services[0].collectionSyncService.start(account.uid, (status, message) => {
            report('collection', status, message)
          }, () => {
            void queryClient.invalidateQueries({ queryKey: ['user-collection'] })
            void queryClient.invalidateQueries({ queryKey: ['home-stats'] })
          })
          stop.push(() => services[0]?.collectionSyncService.stop())
        }
        if (services[1]) {
          services[1].personalDataSyncService.start(account.uid, (status, message) => {
            report('personal', status, message)
          })
          stop.push(() => services[1]?.personalDataSyncService.stop())
        }
        stopServices = () => stop.forEach((stopService) => stopService())
      } catch (error) {
        report('personal', 'error', error instanceof Error ? error.message : 'Falha ao carregar a sincronização.')
      }
    }

    const consentChanged = () => { void updateServices() }
    window.addEventListener('pokedex:cloud-sync-consent-changed', consentChanged)
    void import('../services/firebase/firebaseClient').then(({ accountService }) => {
      if (!active) return
      unsubscribe = accountService.subscribe((nextUser) => {
        user = nextUser
        void updateServices()
      }, (error) => report('personal', 'error', error.message))
    }).catch((error: unknown) => {
      report('personal', 'error', error instanceof Error ? error.message : 'Falha ao carregar a conta.')
    })

    return () => {
      active = false
      generation += 1
      window.removeEventListener('pokedex:cloud-sync-consent-changed', consentChanged)
      unsubscribe()
      stopServices()
    }
  }, [databaseReady, queryClient])

  return null
}
