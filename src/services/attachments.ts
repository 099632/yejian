import { create } from 'zustand'
import type { LinkedMessage, TranslationMessage } from '../i18n/index.js'
import { ApiError, uploadFile } from './api/client.js'
import { classifyApiError, getUploadErrorInfo, isRetryableApiError } from './api/errors.js'
import type { FilePurpose } from './api/types.js'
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
  signal: AbortSignal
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
  | { status: 'done'; serverId: string }
  /** 内联图片（第三方/OpenAI 兼容站点）：不上传，发送时 base64 直接进请求 */
  | { status: 'inline' }
  | { status: 'error'; error: TranslationMessage; retryable: boolean }

type UploadState = { tasks: Record<string, UploadTask> }

export const useUploads = create<UploadState>(() => ({ tasks: {} }))

const setTask = (id: string, task: UploadTask | null) =>
  useUploads.setState((state) => ({
    tasks: task
      ? { ...state.tasks, [id]: task }
      : Object.fromEntries(Object.entries(state.tasks).filter(([key]) => key !== id)),
  }))

/** 把附件标记为内联图片：跳过 Files API 上传 */
export const markAttachmentInline = (id: string) => setTask(id, { status: 'inline' })

/** Blob → base64 数据 URL（内联图片用）；读取失败时 reject */
export const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.readAsDataURL(blob)
  })

const pending = new Map<string, { promise: Promise<string>; controller: AbortController }>()

/**
 * 标记「确实是上传/图片处理失败」的错误。发送前补附件时只有这类错误才显示
 * 「上传失败」；读本地原件等其他错误不能被误标成上传问题。
 */
const UPLOAD_FAILURE = Symbol('yejian.uploadFailure')

const markUploadFailure = <T>(error: T): T => {
  if (error !== null && typeof error === 'object') {
    try {
      Object.defineProperty(error, UPLOAD_FAILURE, { value: true, configurable: true })
    } catch {
      // 不可扩展的错误对象只影响文案归类，不影响上传失败本身。
    }
  }
  return error
}

export const isUploadFailure = (error: unknown): boolean =>
  error instanceof ApiError ||
  (error !== null &&
    typeof error === 'object' &&
    (error as Record<symbol, unknown>)[UPLOAD_FAILURE] === true)

/** 开始（或复用进行中的）上传，返回服务端 file_id；失败时任务记为 error 并抛出原错误 */
export const uploadAttachment = (
  apiKey: string,
  id: string,
  blob: Blob,
  name: string,
  isImage: boolean
): Promise<string> => {
  const current = pending.get(id)
  if (current) {
    return current.promise
  }
  const controller = new AbortController()
  setTask(id, { status: 'uploading' })
  const promise = enqueueUpload(apiKey, id, blob, name, isImage, controller.signal)
    .then((serverId) => {
      setTask(id, { status: 'done', serverId })
      return serverId
    })
    .catch((error: unknown) => {
      if (controller.signal.aborted) {
        setTask(id, null)
      } else {
        markUploadFailure(error)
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
      throw error
    })
    .finally(() => pending.delete(id))
  pending.set(id, { promise, controller })
  return promise
}

export const cancelUpload = (id: string) => {
  pending.get(id)?.controller.abort()
  setTask(id, null)
}

/** 丢掉指定附件的上传任务（例如导入时就没有原件、不可能再补传的附件）。 */
export const clearUploadTasks = (ids: Iterable<string>) => {
  const wanted = new Set(ids)
  if (wanted.size === 0) {
    return
  }
  for (const id of wanted) {
    pending.get(id)?.controller.abort()
  }
  useUploads.setState((state) => ({
    tasks: Object.fromEntries(Object.entries(state.tasks).filter(([key]) => !wanted.has(key))),
  }))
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
