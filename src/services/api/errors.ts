import { ApiError } from './client.js'

/**
 * 接口失败的统一分类。各调用方按自己的场景给同一种情况配不同文案，
 * 例如余额不足在回答、上传、朗读里措辞不同，所以这里只归类，不生成文案。
 */
export type ApiErrorCondition =
  | 'unauthorized'
  | 'insufficientBalance'
  | 'tooLarge'
  | 'rateLimited'
  | 'serverBusy'
  | 'network'
  | 'other'

/** 按 HTTP 状态码归类；没有状态码（请求没到达服务端）时按网络问题处理 */
export const classifyStatus = (status: number | undefined): ApiErrorCondition => {
  if (status === 401) {
    return 'unauthorized'
  }
  if (status === 402) {
    return 'insufficientBalance'
  }
  if (status === 413) {
    return 'tooLarge'
  }
  if (status === 429) {
    return 'rateLimited'
  }
  if ((status ?? 0) >= 500) {
    return 'serverBusy'
  }
  return 'other'
}

export const classifyApiError = (error: unknown): ApiErrorCondition => {
  if (!(error instanceof ApiError)) {
    return 'other'
  }
  if (error.status === undefined) {
    return error.kind === 'network' ? 'network' : 'other'
  }
  return classifyStatus(error.status)
}

/** 重试可能成功的情况：网络、限流、超时、服务端繁忙；参数或鉴权类错误重试无用 */
export const isRetryableApiError = (error: unknown): boolean => {
  const condition = classifyApiError(error)
  if (
    !(error instanceof ApiError) ||
    condition === 'network' ||
    condition === 'rateLimited' ||
    condition === 'serverBusy'
  ) {
    return true
  }
  // 文档解析/上传超时，重试有概率成功
  return error.status === 408 || error.status === 504
}

/** 服务端判定附件失效的情况：本地有原件时重新上传即可自愈 */
export type FileErrorCode = 'fileIdMissing' | 'fileDataMissing' | 'invalidFileId'

/** 400 只带 message 文本，按文案前缀区分；顺序无关，互不重叠 */
const FILE_ERROR_PATTERNS: ReadonlyArray<readonly [FileErrorCode, RegExp]> = [
  ['fileIdMissing', /file_ids do not exist or are not created under your account/i],
  ['fileDataMissing', /file data not found for file_id/i],
  ['invalidFileId', /\.source\.file_id: invalid file_id/i],
]

/**
 * 只识别「附件 file_id 失效」这一类 400：服务端查不到文件、文件数据丢失、file_id 格式非法。
 * 其余错误（限流、余额、purpose 不合规等）不在这里处理，保持原有失败提示。
 */
export const getFileErrorCode = (error: unknown): FileErrorCode | null => {
  if (!(error instanceof ApiError) || error.status !== 400) {
    return null
  }
  return FILE_ERROR_PATTERNS.find(([, pattern]) => pattern.test(error.message))?.[0] ?? null
}

/** 从报错文案里取出服务端 file_id，用于只重置真正失效的附件 */
export const extractFileIds = (message: string): string[] => [
  ...new Set(message.match(/file-api-[\w-]+/g) ?? []),
]

/** 上传失败里能识别出具体原因的情况；其余统一按「上传失败」处理 */
export type UploadErrorCode =
  | 'fileCountLimit'
  | 'storageLimit'
  | 'parseFailed'
  | 'insufficientBalance'
  | 'uploadTimeout'
  | 'parseTimeout'
  | 'tooLarge'
  | 'tooManyDocuments'
  | 'endpointUnsupported'
  | 'purposeRejected'

export type UploadErrorInfo = { code: UploadErrorCode; limit?: string }

/** 服务端无法解析文件内容：图片损坏或尺寸过大、格式不受支持、加密、文档解析失败 */
const PARSE_FAILED_PATTERNS = [
  /You have uploaded an (unsupported|invalid) (file|image)/i,
  /The image is too large to process/i,
  /password-protected/i,
  /Failed to recognize the file/i,
  // 中文网关/服务端常见说法
  /无法识别|识别失败|解析失败|文件(已)?损坏|不支持(的)?文件|文件加密|加密文件/,
  /unsupported (file|format)|invalid (file|format)|could not (parse|recognize)/i,
  /too many pages|page limit|页数(超过|超限)/i,
]

/** purpose 不被接受：第三方中转或旧接口只认 user_data 时会出现 */
const PURPOSE_REJECTED_PATTERNS = [
  /purpose.*(invalid|unsupported|not supported|not allowed|must be)/i,
  /(invalid|unsupported|unknown).*purpose/i,
]

/**
 * 识别 Files API 上传失败。配额类文案带上限数值，单个 Key 与账号合计（across all sub keys）共用同一提示。
 * 除了 400 的文案匹配，也覆盖文档解析会返回的 402/404/405/408/413/429/504。
 */
/** 服务端因图片尺寸超限（宽/高 > 8192px）拒绝本轮请求：可缩小后重试 */
export const isOversizeImageMessage = (message: string): boolean =>
  /The image is too large to process/i.test(message)

export const getUploadErrorInfo = (error: unknown): UploadErrorInfo | null => {
  if (!(error instanceof ApiError)) {
    return null
  }
  const { message, status } = error
  if (status === 404 || status === 405) {
    return { code: 'endpointUnsupported' }
  }
  if (status === 402) {
    return { code: 'insufficientBalance' }
  }
  if (status === 408) {
    return { code: 'uploadTimeout' }
  }
  if (status === 413) {
    return { code: 'tooLarge' }
  }
  if (status === 429) {
    return { code: 'tooManyDocuments' }
  }
  if (status === 504) {
    return { code: 'parseTimeout' }
  }
  if (status !== 400) {
    return null
  }
  const count = /User file count limit exceeded.*?limit (\d+)/i.exec(message)
  if (count) {
    return { code: 'fileCountLimit', limit: count[1] }
  }
  const storage = /User storage quota exceeded.*?limit ([\d.]+) GB/i.exec(message)
  if (storage) {
    return { code: 'storageLimit', limit: storage[1] }
  }
  if (PURPOSE_REJECTED_PATTERNS.some((pattern) => pattern.test(message))) {
    return { code: 'purposeRejected' }
  }
  if (PARSE_FAILED_PATTERNS.some((pattern) => pattern.test(message))) {
    return { code: 'parseFailed' }
  }
  return null
}

/**
 * 第三方中转站把上游错误原样塞回来时的「人话翻译」：
 * - Google AI Studio 的内容审核拒绝（prohibited_content / 451）；
 * - 中转站预扣费失败 / 额度不足。
 * 命中时返回本地文案 key，调用方在报错处优先展示。
 */
export const describeUpstreamRejection = (
  message: string | undefined
): { key: 'relayUpstreamPolicy' | 'relayQuotaInsufficient' } | undefined => {
  if (!message) {
    return undefined
  }
  if (/prohibited_content|Generative AI Prohibited Use|AI Studio 拒绝|sensitive words/i.test(message)) {
    return { key: 'relayUpstreamPolicy' }
  }
  if (/预扣费额度失败|预扣费失败|remaining quota|insufficient.*quota|额度不足/i.test(message)) {
    return { key: 'relayQuotaInsufficient' }
  }
  return undefined
}
