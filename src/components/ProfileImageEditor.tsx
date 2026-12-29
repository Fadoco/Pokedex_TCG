import { useEffect, useRef, useState } from 'react'
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonModal,
  IonTitle,
  IonToolbar,
} from '@ionic/react'

type ProfileMediaKey = 'avatar' | 'cover'
type CropPosition = { x: number; y: number }
type FrameSize = { width: number; height: number }

interface ProfileImageEditorProps {
  mediaKey: ProfileMediaKey
  file: File
  saving: boolean
  onCancel: () => void
  onSave: (file: File) => Promise<void>
}

export function ProfileImageEditor({ mediaKey, file, saving, onCancel, onSave }: ProfileImageEditorProps) {
  const frameRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imageRef = useRef<HTMLImageElement | null>(null)
  const dragStart = useRef<{ x: number; y: number; position: CropPosition } | null>(null)
  const [frameSize, setFrameSize] = useState<FrameSize>({ width: 0, height: 0 })
  const [modalPresented, setModalPresented] = useState(false)
  const [imageLoaded, setImageLoaded] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [position, setPosition] = useState<CropPosition>({ x: 0.5, y: 0.5 })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    let disposed = false
    image.onload = () => {
      if (disposed) return
      imageRef.current = image
      setImageLoaded(true)
      setError(null)
      const frame = frameRef.current
      if (frame) {
        const bounds = frame.getBoundingClientRect()
        setFrameSize({ width: bounds.width, height: bounds.height })
      }
    }
    image.onerror = () => {
      if (!disposed) setError('Não foi possível abrir esta imagem. Tente outro arquivo.')
    }
    image.src = url
    return () => {
      disposed = true
      image.onload = null
      image.onerror = null
      if (imageRef.current === image) imageRef.current = null
      URL.revokeObjectURL(url)
    }
  }, [file])

  useEffect(() => {
    if (!modalPresented) return
    const frame = frameRef.current
    if (!frame) return
    const measure = () => {
      const bounds = frame.getBoundingClientRect()
      setFrameSize({ width: bounds.width, height: bounds.height })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [modalPresented])

  useEffect(() => {
    const image = imageRef.current
    const canvas = canvasRef.current
    if (!image || !canvas || frameSize.width <= 0 || frameSize.height <= 0) return

    const outputWidth = mediaKey === 'avatar' ? 900 : 1600
    const outputHeight = mediaKey === 'avatar' ? 900 : 700
    const scale = Math.max(frameSize.width / image.naturalWidth, frameSize.height / image.naturalHeight) * zoom
    const overflowX = Math.max(0, image.naturalWidth * scale - frameSize.width)
    const overflowY = Math.max(0, image.naturalHeight * scale - frameSize.height)
    const sourceWidth = frameSize.width / scale
    const sourceHeight = frameSize.height / scale
    const sourceX = Math.min(image.naturalWidth - sourceWidth, Math.max(0, overflowX * position.x / scale))
    const sourceY = Math.min(image.naturalHeight - sourceHeight, Math.max(0, overflowY * position.y / scale))

    canvas.width = outputWidth
    canvas.height = outputHeight
    const context = canvas.getContext('2d')
    if (!context) {
      setError('Não foi possível preparar a imagem neste dispositivo.')
      return
    }
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, outputWidth, outputHeight)
  }, [frameSize, imageLoaded, mediaKey, modalPresented, position, zoom])

  const moveCrop = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStart.current
    const image = imageRef.current
    if (!start || !image || frameSize.width <= 0 || frameSize.height <= 0) return
    const scale = Math.max(frameSize.width / image.naturalWidth, frameSize.height / image.naturalHeight) * zoom
    const overflowX = Math.max(1, image.naturalWidth * scale - frameSize.width)
    const overflowY = Math.max(1, image.naturalHeight * scale - frameSize.height)
    setPosition({
      x: Math.min(1, Math.max(0, start.position.x - (event.clientX - start.x) / overflowX)),
      y: Math.min(1, Math.max(0, start.position.y - (event.clientY - start.y) / overflowY)),
    })
  }

  const save = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    setError(null)
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => {
          if (result) resolve(result)
          else reject(new Error('Não foi possível gerar a imagem recortada.'))
        }, file.type, file.type === 'image/png' ? undefined : 0.9)
      })
      const extension = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg'
      await onSave(new File([blob], `${mediaKey}-carddex.${extension}`, { type: blob.type }))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível salvar a imagem.')
    }
  }

  const resetCrop = () => {
    setZoom(1)
    setPosition({ x: 0.5, y: 0.5 })
  }

  return (
    <IonModal
      isOpen
      className="profile-image-editor-modal"
      onDidPresent={() => setModalPresented(true)}
      onDidDismiss={onCancel}
    >
      <IonHeader>
        <IonToolbar>
          <IonTitle>Ajustar {mediaKey === 'avatar' ? 'foto' : 'capa'}</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={onCancel}>Cancelar</IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent className="ion-padding">
        <section className="profile-image-editor">
          <p className="profile-edit-hint">Arraste a imagem para posicionar e use o controle para ajustar o zoom.</p>
          <div
            ref={frameRef}
            className={`profile-image-crop-frame ${mediaKey === 'avatar' ? 'is-avatar' : 'is-cover'}`}
            onPointerDown={(event) => {
              dragStart.current = { x: event.clientX, y: event.clientY, position }
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={moveCrop}
            onPointerUp={() => { dragStart.current = null }}
            onPointerCancel={() => { dragStart.current = null }}
            role="group"
            aria-label={`Prévia do recorte da ${mediaKey === 'avatar' ? 'foto' : 'capa'}`}
          >
            <canvas ref={canvasRef} aria-hidden="true" />
            <span className="profile-image-crop-guide" aria-hidden="true" />
          </div>
          <label className="profile-image-zoom-control">
            <span>Zoom: {zoom.toFixed(1)}×</span>
            <input
              aria-label="Zoom da imagem"
              type="range"
              min="1"
              max="3"
              step="0.05"
              value={zoom}
              onChange={(event) => setZoom(Number(event.currentTarget.value))}
            />
          </label>
          <IonButton fill="clear" onClick={resetCrop}>Centralizar imagem</IonButton>
          {error && <p className="form-error" role="alert">{error}</p>}
          <IonButton expand="block" disabled={saving || !imageLoaded} onClick={() => void save()}>
            {saving ? 'Salvando imagem...' : 'Usar esta imagem'}
          </IonButton>
        </section>
      </IonContent>
    </IonModal>
  )
}
