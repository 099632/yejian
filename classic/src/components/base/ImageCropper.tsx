import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from './Button.js'
import { Modal } from './Modal.js'
import styles from './ImageCropper.module.css'

const WIDTH = 300
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** 上传图片的裁剪器：拖动选区域、滑杆缩放，确认后输出固定比例 */
export const ImageCropper = ({
  file,
  title,
  aspect,
  outputWidth,
  onCancel,
  onCrop,
}: {
  file: File
  title: string
  /** 宽 / 高 */
  aspect: number
  outputWidth: number
  onCancel: () => void
  onCrop: (dataUrl: string) => void
}) => {
  const t = useTranslate()
  const height = Math.round(WIDTH / aspect)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const [url, setUrl] = useState('')
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })

  useEffect(() => {
    const next = URL.createObjectURL(file)
    setUrl(next)
    setSize({ w: 0, h: 0 })
    setZoom(1)
    setOffset({ x: 0, y: 0 })
    return () => URL.revokeObjectURL(next)
  }, [file])

  const baseScale =
    size.w > 0 ? Math.max(WIDTH / size.w, height / size.h) : 0
  const display = { w: size.w * baseScale * zoom, h: size.h * baseScale * zoom }
  const limitX = Math.max(0, (display.w - WIDTH) / 2)
  const limitY = Math.max(0, (display.h - height) / 2)

  const move = (x: number, y: number) => {
    setOffset({ x: clamp(x, -limitX, limitX), y: clamp(y, -limitY, limitY) })
  }

  const changeZoom = (next: number) => {
    const z = clamp(next, 1, 3)
    const nx = clamp(offset.x, -Math.max(0, (size.w * baseScale * z - WIDTH) / 2), Math.max(0, (size.w * baseScale * z - WIDTH) / 2))
    const ny = clamp(offset.y, -Math.max(0, (size.h * baseScale * z - height) / 2), Math.max(0, (size.h * baseScale * z - height) / 2))
    setZoom(z)
    setOffset({ x: nx, y: ny })
  }

  const confirm = () => {
    const image = imgRef.current
    if (!image || !size.w) {
      return
    }
    const scale = baseScale * zoom
    const sx = (WIDTH / 2 + offset.x - display.w / 2) / scale * -1
    const sy = (height / 2 + offset.y - display.h / 2) / scale * -1
    const sw = WIDTH / scale
    const sh = height / scale
    const canvas = document.createElement('canvas')
    canvas.width = outputWidth
    canvas.height = Math.round(outputWidth / aspect)
    const context = canvas.getContext('2d')
    if (!context) {
      return
    }
    context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
    onCrop(canvas.toDataURL('image/jpeg', 0.9))
  }

  return (
    <Modal
      title={title}
      closable
      onClose={onCancel}
      className={styles.modal}
      footer={
        <>
          <Button variant="outlined" size="m" onClick={onCancel}>
            {t('cancel')}
          </Button>
          <Button size="m" disabled={!size.w} onClick={confirm}>
            {t('cropApply')}
          </Button>
        </>
      }
    >
      <div
        className={styles.viewport}
        style={{ '--crop-aspect': aspect, '--crop-height': `${height / WIDTH * 100}%` } as CSSProperties}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          dragRef.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y }
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current
          if (!drag) {
            return
          }
          const renderedWidth = event.currentTarget.getBoundingClientRect().width
          const scale = WIDTH / renderedWidth
          move(drag.ox + (event.clientX - drag.x) * scale, drag.oy + (event.clientY - drag.y) * scale)
        }}
        onPointerUp={() => {
          dragRef.current = null
        }}
        onPointerCancel={() => {
          dragRef.current = null
        }}
      >
        <img
          ref={imgRef}
          src={url}
          alt=""
          draggable={false}
          style={{
            width: display.w ? `${display.w / WIDTH * 100}%` : undefined,
            height: display.h ? `${display.h / height * 100}%` : undefined,
            left: `${50 + offset.x / WIDTH * 100}%`,
            top: `${50 + offset.y / height * 100}%`,
          }}
          onLoad={(event) => {
            const image = event.currentTarget
            setSize({ w: image.naturalWidth, h: image.naturalHeight })
          }}
        />
        <div className={styles.grid} />
      </div>
      <div className={styles.controls}>
        <span>{t('cropZoom')}</span>
        <input
          type="range"
          aria-label={t('cropZoom')}
          min={1}
          max={3}
          step={0.01}
          value={zoom}
          onChange={(event) => changeZoom(Number(event.target.value))}
        />
      </div>
      <p className={styles.hint}>{t('cropHint')}</p>
    </Modal>
  )
}
