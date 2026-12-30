import { Capacitor, registerPlugin } from '@capacitor/core'

const releaseEndpoint = 'https://api.github.com/repos/Fadoco/Pokedex_TCG/releases/latest'
const releaseTagPrefix = 'carddex-build-'
const apkAssetName = 'carddex.apk'
const firstReleaseVersionCode = 1001
const currentVersionCode = Number(import.meta.env.VITE_ANDROID_VERSION_CODE ?? '1')
const currentVersionName = import.meta.env.VITE_ANDROID_VERSION_NAME?.trim() || '1.0'

interface AndroidApkUpdaterPlugin {
  downloadAndInstall(options: { url: string; versionCode: number; sha256: string }): Promise<void>
}

const androidApkUpdater = registerPlugin<AndroidApkUpdaterPlugin>('AndroidApkUpdater')

export interface AndroidUpdate {
  versionCode: number
  versionName: string
  downloadUrl: string
  sha256: string
}

export function getCurrentAndroidVersion() {
  return {
    versionCode: currentVersionCode,
    versionName: `CardDex ${currentVersionName}`,
  }
}

export type AndroidUpdateCheck =
  | { status: 'no-release' }
  | { status: 'current' }
  | { status: 'migration-required'; update: AndroidUpdate }
  | { status: 'available'; update: AndroidUpdate }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

if (!Number.isSafeInteger(currentVersionCode) || currentVersionCode < 1) {
  throw new Error('VITE_ANDROID_VERSION_CODE deve ser um inteiro positivo.')
}

export async function checkForAndroidUpdate(installedVersionCode = currentVersionCode): Promise<AndroidUpdateCheck> {
  if (!Number.isSafeInteger(installedVersionCode) || installedVersionCode < 1) {
    throw new Error('O código da versão instalada é inválido.')
  }

  const response = await fetch(releaseEndpoint, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
  })

  if (response.status === 404) return { status: 'no-release' }
  if (response.status === 403) throw new Error('O GitHub limitou temporariamente a consulta de atualizações.')
  if (!response.ok) throw new Error(`Falha ao consultar atualizações (HTTP ${response.status}).`)

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new Error('A resposta de atualização do GitHub não contém JSON válido.')
  }

  if (!isRecord(payload) || typeof payload.tag_name !== 'string' || !Array.isArray(payload.assets)) {
    throw new Error('A publicação mais recente não tem o formato esperado.')
  }

  const tagName = payload.tag_name
  if (!tagName.startsWith(releaseTagPrefix)) {
    throw new Error('A publicação mais recente não tem uma versão CardDex válida.')
  }
  const versionCode = Number(tagName.slice(releaseTagPrefix.length))
  if (!Number.isSafeInteger(versionCode) || versionCode < 1) {
    throw new Error('A publicação mais recente tem um código de versão inválido.')
  }

  const apkAsset = payload.assets.find((asset: unknown) => isRecord(asset) && asset.name === apkAssetName)
  if (!isRecord(apkAsset) || typeof apkAsset.browser_download_url !== 'string') {
    throw new Error('O APK não está disponível na publicação mais recente.')
  }
  if (typeof apkAsset.digest !== 'string' || !/^sha256:[a-f0-9]{64}$/i.test(apkAsset.digest)) {
    throw new Error('A publicação não informa um SHA-256 válido para o APK oficial.')
  }

  const expectedDownloadUrl = `https://github.com/Fadoco/Pokedex_TCG/releases/download/${tagName}/${apkAssetName}`
  if (apkAsset.browser_download_url !== expectedDownloadUrl) {
    throw new Error('O endereço do APK não corresponde à publicação oficial do CardDex.')
  }

  const versionName = typeof payload.name === 'string' && payload.name.trim()
    ? payload.name.trim()
    : `CardDex ${versionCode}`
  if (versionCode <= installedVersionCode) return { status: 'current' }

  const update = {
    versionCode,
    versionName,
    downloadUrl: expectedDownloadUrl,
    sha256: apkAsset.digest.slice('sha256:'.length).toLowerCase(),
  }
  return installedVersionCode < firstReleaseVersionCode
    ? { status: 'migration-required', update }
    : { status: 'available', update }
}

export async function openAndroidUpdateDownload(update: AndroidUpdate): Promise<void> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    throw new Error('O download de atualização está disponível somente no app Android.')
  }

  const { Browser } = await import('@capacitor/browser')
  await Browser.open({ url: update.downloadUrl })
}

export async function downloadAndInstallAndroidUpdate(update: AndroidUpdate): Promise<void> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    throw new Error('A instalação de atualização está disponível somente no app Android.')
  }
  if (!Number.isSafeInteger(update.versionCode) || update.versionCode < 1) {
    throw new Error('O código da atualização é inválido.')
  }
  if (!/^[a-f0-9]{64}$/i.test(update.sha256)) {
    throw new Error('O SHA-256 do APK oficial é inválido.')
  }

  const expectedUrl = `https://github.com/Fadoco/Pokedex_TCG/releases/download/${releaseTagPrefix}${update.versionCode}/${apkAssetName}`
  if (update.downloadUrl !== expectedUrl) {
    throw new Error('O endereço do APK não corresponde à publicação oficial do CardDex.')
  }

  await androidApkUpdater.downloadAndInstall({
    url: update.downloadUrl,
    versionCode: update.versionCode,
    sha256: update.sha256.toLowerCase(),
  })
}
