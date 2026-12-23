import { create } from 'zustand'
import type { LinkedMessage, TranslationMessage } from '../i18n/index.js'
import { ApiError, assertApiConnection, uploadFile } from './api/client.js'
import { classifyApiError, getUploadErrorInfo, isRetryableApiError } from './api/errors.js'
import type { FilePurpose } from './api/types.js'
import { useSettings } from './settings.js'
import { ACCEPT_FILE_EXTS } from './uploadExts.js'

/** 允许上传的扩展名，按扩展名白名单过滤，清单见 uploadExts.ts */
export const ACCEPTED_EXTS = ACCEPT_FILE_EXTS
/** 选择文件对话框的过滤条件 */
export const ACCEPT = ACCEPTED_EXTS.map((ext) => `.${ext}`).join(',')
/** 图片上限与 Files API 一致 */
export const MAX_IMAGE_SIZE_MB = 64

/** 模型服务对图片尺寸的硬限制：宽、高各自不得超过 8192 像素，超了整条请求会被拒 */
export const MAX_IMAGE_SIDE = 8192

/** 超限时等比缩放到最长边不超过 limit；返回缩放比例（1 表示不用缩） */
export const fitImageSide = (width: number, height: number, limit = MAX_IMAGE_SIDE): number => {
  const longest = Math.max(width, height)
  return longest > limit ? limit / longest : 1
}
/** PDF、Word、PowerPoint 等需要解析的文档上限与 Files API 一致 */
export const MAX_DOCUMENT_SIZE_MB = 100
/** 按 user_data 上传的文件（纯文本、代码、表格、电子书）原文件上限更小 */
export const MAX_USER_DATA_SIZE_MB = 32
export const MAX_COUNT = 50
/** 同时上传的文件数 */
const MAX_CONCURRENT = 3

/** 文件扩展名（小写，不含点）；没有扩展名时为空 */
export const getFileExt = (name: string) => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export const isAcceptedExt = (name: string) => ACCEPTED_EXTS.includes(getFileExt(name))

/** 需要服务端做版面解析的文档；其余非图片文件（纯文本、代码、表格、电子书）无需解析 */
const LAYOUT_RECOGNITION_EXTS = new Set(['pdf', 'doc', 'docx', 'ppt', 'pptx'])

/** 上传时的 purpose：图片不传，PDF 与 Word、PPT 做版面解析，其余按 user_data 上传 */
export const getUploadPurpose = (name: string, isImage: boolean): FilePurpose | null => {
  if (isImage) {
    return null
  }
  return LAYOUT_RECOGNITION_EXTS.has(getFileExt(name)) ? 'rich_layout_recognition' : 'user_data'
}

/** 文件允许的最大体积（MB），按图片、解析文档、user_data 三类区分 */
const getMaxSizeMB = (file: File) => {
  if (isImage(resolveMimeType(file))) {
    return MAX_IMAGE_SIZE_MB
  }
  return getUploadPurpose(file.name, false) === 'user_data'
    ? MAX_USER_DATA_SIZE_MB
    : MAX_DOCUMENT_SIZE_MB
}

/** 读取图片真实格式；DeepSeek 只看内容，不看扩展名/声明 MIME。 */
const sniffImage = async (blob: Blob): Promise<'png' | 'jpeg' | 'gif' | 'webp' | 'other'> => {
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer())
  const starts = (...prefix: number[]) => prefix.every((byte, index) => bytes[index] === byte)
  if (starts(0xff, 0xd8, 0xff)) {
    return 'jpeg'
  }
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return 'png'
  }
  const text = new TextDecoder('ascii').decode(bytes)
  if (text.startsWith('GIF87a') || text.startsWith('GIF89a')) {
    return 'gif'
  }
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') {
    return 'webp'
  }
  return 'other'
}

const canvasPng = async (blob: Blob, maxSide = 2048): Promise<Blob> => {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = url
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('decode failed'))
    })
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('canvas unavailable')
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!png) {
      throw new Error('encode failed')
    }
    return png
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * 服务端限制：宽高各自不能超过 8192 像素，超了会在「调模型」这一步整条失败，
 * 并把服务端英文原文甩给用户（2026-11-26 经典版用户反馈）。
 * 这里只处理超限的图：等比缩到限制内，照片编 JPEG(0.92)，PNG 保持 PNG（截图/透明）；
 * 没超限的图原样返回，一个像素都不动。
 */
export const shrinkOversizeImage = async (file: Blob, name = 'image'): Promise<Blob> => {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = url
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('decode failed'))
    })
    const scale = fitImageSide(image.naturalWidth, image.naturalHeight)
    if (scale >= 1) {
      return file
    }
    // 动图缩放会只剩第一帧，宁可让用户自己处理，也不悄悄丢掉动画
    if (file.type === 'image/gif') {
      throw new ApiError('http', { key: 'uploadImageTooLarge', params: { side: String(MAX_IMAGE_SIDE) } }, 400)
    }
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('canvas unavailable')
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const keepPng = file.type === 'image/png'
    const mime = keepPng ? 'image/png' : 'image/jpeg'
    const encoded = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mime, keepPng ? undefined : 0.92)
    )
    if (!encoded) {
      throw new Error('encode failed')
    }
    return new File([encoded], name.replace(/\.[^.]+$/, '') + (keepPng ? '.png' : '.jpg'), {
      type: mime,
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** 把 BMP/SVG/TIFF/AVIF 等浏览器能解码但 API 不接受的图转成 PNG。 */
export const isSupportedImageBlob = async (blob: Blob): Promise<boolean> =>
  (await sniffImage(blob)) !== 'other'

/** 服务端已经拒绝过一次的图片：即使本地嗅探是 PNG/JPEG，也强制重新编码成 PNG。 */
const forceReencode = new Set<string>()
export const forceReencodeImage = (id: string) => {
  forceReencode.add(id)
}

const normalizeImage = async (file: File, force = false): Promise<File> => {
  if (!force && (await sniffImage(file)) !== 'other') {
    // 支持格式里可能有超大图（相机原图/长截图）：超限的缩到服务端限制内，其余原样
    try {
      return (await shrinkOversizeImage(file, file.name)) as File
    } catch (error) {
      if (error instanceof ApiError) {
        throw error
      }
      return file
    }
  }
  try {
    const png = await canvasPng(file)
    const name = file.name.replace(/\.[^.]+$/, '') || 'image'
    return new File([png], `${name}.png`, { type: 'image/png' })
  } catch {
    throw new ApiError('http', { key: 'uploadUnsupportedImage' }, 400)
  }
}

/** 添加前校验：格式 → 大小 → 数量，任一不满足即整批不添加 */
export const validateFiles = (files: File[], currentCount: number): TranslationMessage | null => {
  if (files.some((file) => !isAcceptedExt(file.name))) {
    return { key: 'uploadUnsupportedFormat' }
  }
  const oversized = files.find((file) => file.size > getMaxSizeMB(file) * 1024 * 1024)
  if (oversized) {
    return { key: 'uploadMaxMBSize', params: { size: getMaxSizeMB(oversized) } }
  }
  if (currentCount + files.length > MAX_COUNT) {
    return { key: 'uploadMaxFiles', params: { count: MAX_COUNT } }
  }
  return null
}

/**
 * 上传失败在附件上显示的文案：能识别出原因时给出可操作的具体文案，其余统一「上传失败」。
 * 服务端原文多为英文且较长，不直接展示（完整原文在「设置 → API → 调用日志」里）。
 */
export const describeUploadError = (error: unknown): TranslationMessage => {
  if (error instanceof ApiError && error.localMessage) {
    return error.localMessage
  }
  const info = getUploadErrorInfo(error)
  switch (info?.code) {
    case 'insufficientBalance':
      return { key: 'uploadInsufficientBalance' }
    case 'uploadTimeout':
      return { key: 'uploadTimeout' }
    case 'parseTimeout':
      return { key: 'uploadParseTimeout' }
    case 'tooLarge':
      return { key: 'uploadTooLarge' }
    case 'tooManyDocuments':
      return { key: 'uploadTooManyDocuments' }
    case 'endpointUnsupported':
      return { key: 'uploadEndpointUnsupported' }
    case 'purposeRejected':
      return { key: 'uploadPurposeRejected' }
    case 'parseFailed':
      return { key: 'uploadParseFailed' }
    default:
      break
  }
  const condition = classifyApiError(error)
  if (condition === 'unauthorized') {
    return { key: 'uploadUnauthorized' }
  }
  if (condition === 'network') {
    return { key: 'uploadNetwork' }
  }
  if (condition === 'serverBusy') {
    return { key: 'uploadServerBusy' }
  }
  return { key: 'uploadFileStatusFailed' }
}

type NoticeListener = (notice: LinkedMessage) => void
const noticeListeners = new Set<NoticeListener>()

/** 主动发一条上传相关提示（例如历史图片补传失败被跳过），由界面层转成 toast */
export const emitUploadNotice = (notice: LinkedMessage) => {
  for (const listener of noticeListeners) {
    listener(notice)
  }
}

/** 订阅需要额外提示的上传失败（配额达到上限），由界面层转成 toast */
export const onUploadNotice = (listener: NoticeListener) => {
  noticeListeners.add(listener)
  return () => {
    noticeListeners.delete(listener)
  }
}

/** 删除已上传文件的接口文档 */
const DELETE_FILE_DOCS_URL = 'https://api-docs.deepseek.com/api/delete-file'

/** 文件数或存储空间达到上限：附件上只放得下「上传失败」，原因另用 toast 说明并引导删除旧文件 */
export const describeUploadQuota = (error: unknown): LinkedMessage | undefined => {
  const info = getUploadErrorInfo(error)
  const link = { key: 'uploadDeleteFiles', href: DELETE_FILE_DOCS_URL } as const
  if (info?.code === 'fileCountLimit') {
    return { type: 'error', key: 'uploadFileCountLimit', params: { limit: info.limit ?? '' }, link }
  }
  if (info?.code === 'storageLimit') {
    return { type: 'error', key: 'uploadStorageLimit', params: { limit: info.limit ?? '' }, link }
  }
  return undefined
}

type Job = () => Promise<void>
const queue: Job[] = []
let running = 0

const next = () => {
  while (running < MAX_CONCURRENT) {
    const job = queue.shift()
    if (!job) {
      return
    }
    running++
    void job().finally(() => {
      running--
      next()
    })
  }
}

/** 排队上传，最多同时上传 MAX_CONCURRENT 个；排队期间中止的任务不会发出请求 */
const enqueueUpload = (
  apiKey: string,
  id: string,
  file: Blob,
  name: string,
  isImage: boolean,
  signal: AbortSignal,
  revision: number
) =>
  new Promise<string>((resolve, reject) => {
    queue.push(async () => {
      if (signal.aborted) {
        reject(signal.reason)
        return
      }
      try {
        const body = file instanceof File ? file : new File([file], name, { type: file.type })
        const upload = isImage ? await normalizeImage(body, forceReencode.delete(id)) : body
        assertApiConnection(revision, apiKey)
        signal.throwIfAborted()
        resolve((await uploadFile(apiKey, upload, getUploadPurpose(upload.name, isImage), signal)).id)
      } catch (error) {
        reject(error)
      }
    })
    next()
  })

/**
 * 上传任务按附件的本地 id 登记：输入框选中即开始上传，全部成功后携带 serverId 发送，
 * 不会重复上传；导入的历史附件没有任务，发送前按本地原件补传。
 * 任务只在内存里，历史附件补传未完成时，刷新后会在下次请求前重新上传。
 */
export type UploadTask =
  | { status: 'uploading' }
  | { status: 'done'; serverId: string; serverScope: string }
  | { status: 'error'; error: TranslationMessage; retryable: boolean }

type UploadState = { tasks: Record<string, UploadTask> }

export const useUploads = create<UploadState>(() => ({ tasks: {} }))

const setTask = (id: string, task: UploadTask | null) =>
  useUploads.setState((state) => ({
    tasks: task
      ? { ...state.tasks, [id]: task }
      : Object.fromEntries(Object.entries(state.tasks).filter(([key]) => key !== id)),
  }))

const pending = new Map<string, {
  promise: Promise<string>
  controller: AbortController
  revision: number
}>()

/** 开始（或复用进行中的）上传，返回服务端 file_id；失败时任务记为 error 并抛出原错误 */
export const uploadAttachment = (
  apiKey: string,
  id: string,
  blob: Blob,
  name: string,
  isImage: boolean
): Promise<string> => {
  const { apiConnectionRevision: revision, apiFileScope: scope } = useSettings.getState()
  const current = pending.get(id)
  if (current?.revision === revision) {
    return current.promise
  }
  current?.controller.abort()
  const controller = new AbortController()
  const stillCurrent = () => pending.get(id)?.controller === controller
  setTask(id, { status: 'uploading' })
  const promise = enqueueUpload(apiKey, id, blob, name, isImage, controller.signal, revision)
    .then((serverId) => {
      if (stillCurrent()) {
        setTask(id, { status: 'done', serverId, serverScope: scope })
      }
      return serverId
    })
    .catch((error: unknown) => {
      if (stillCurrent()) {
        if (controller.signal.aborted) {
          setTask(id, null)
        } else {
          setTask(id, {
            status: 'error',
            error: describeUploadError(error),
            retryable: isRetryableApiError(error),
          })
          const notice = describeUploadQuota(error)
          if (notice) {
            for (const listener of noticeListeners) {
              listener(notice)
            }
          }
        }
      }
      throw error
    })
    .finally(() => {
      if (stillCurrent()) {
        pending.delete(id)
      }
    })
  pending.set(id, { promise, controller, revision })
  return promise
}

export const cancelUpload = (id: string) => {
  pending.get(id)?.controller.abort()
  setTask(id, null)
}

/** 各扩展名对应的 MIME：部分系统（如 Windows）给不出 file.type，按扩展名补齐 */
const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

/** 取文件的 MIME：优先用浏览器给出的类型，缺失时按扩展名推断 */
export const resolveMimeType = (file: File) => file.type || MIME_BY_EXT[getFileExt(file.name)] || ''

export const isImage = (mimeType: string) => mimeType.startsWith('image/')

/** 文件扩展名（大写），用于卡片元信息 */
export const getExtension = (name: string) => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toUpperCase() : ''
}

export const formatSize = (bytes: number) => {
  if (bytes < 1024) {
    return `${bytes} B`
  }
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}
