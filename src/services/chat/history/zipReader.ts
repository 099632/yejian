import { Inflate } from 'fflate'

// 一次读一个较大的块，减少移动端 File.slice 的往返次数。
const READ_CHUNK_BYTES = 1024 * 1024
// 控制每轮同步解压的工作量；输出交给调用方保存后才继续解压。
const INFLATE_CHUNK_BYTES = 256 * 1024

/** ZIP 结构损坏或使用了不支持的特性 */
export class ArchiveError extends Error {
  constructor() {
    super('Invalid or unsupported history archive')
    this.name = 'ArchiveError'
  }
}

const invalid = (): never => {
  throw new ArchiveError()
}

/** 本地文件头签名 PK\x03\x04，用于在解析前区分 ZIP 与其他文件。 */
export const isZipFile = async (file: File) => {
  const bytes = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  return bytes.length === 4 && bytes.every((byte, index) => byte === [0x50, 0x4b, 3, 4][index])
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value
  for (let bit = 0; bit < 8; bit++) {
    crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return crc >>> 0
})

const readBytes = async (file: File, start: number, length: number) => {
  if (start < 0 || length < 0 || start + length > file.size) {
    invalid()
  }
  const bytes = new Uint8Array(await file.slice(start, start + length).arrayBuffer())
  if (bytes.length !== length) {
    invalid()
  }
  return bytes
}

/** ZIP64、分卷与加密文件不属于导出格式，一律拒绝。 */
const checkExtra = (bytes: Uint8Array) => {
  const view = viewOf(bytes)
  let offset = 0
  while (offset < bytes.length) {
    if (offset + 4 > bytes.length || view.getUint16(offset, true) === 1) {
      invalid()
    }
    offset += 4 + view.getUint16(offset + 2, true)
    if (offset > bytes.length) {
      invalid()
    }
  }
}

const decodePath = (bytes: Uint8Array, flags: number) => {
  // 非 UTF-8 编码的 ZIP 文件名仅接受 ASCII，确保附件路径解码准确。
  if (!(flags & 0x800) && bytes.some((byte) => byte > 0x7f)) {
    invalid()
  }
  const path = new TextDecoder('utf-8', { fatal: true }).decode(bytes).normalize('NFC')
  if (!path || path.includes('\\') || path.includes('\0') || /^[A-Za-z]:/.test(path)) {
    invalid()
  }
  const parts = (path.endsWith('/') ? path.slice(0, -1) : path).split('/')
  if (parts.some((part) => !part || part === '.' || part === '..')) {
    invalid()
  }
  return path
}

type Entry = {
  path: string
  name: Uint8Array
  flags: number
  method: number
  crc: number
  compressedSize: number
  size: number
  offset: number
  /** 中央目录里记录的扩展字段长度，用于一次性读本地文件头 */
  extraLength: number
}

const readDirectory = async (file: File): Promise<{ entries: Entry[]; offset: number }> => {
  if (file.size < 22) {
    invalid()
  }
  const tailStart = Math.max(0, file.size - 22 - 0xffff)
  const tail = await readBytes(file, tailStart, file.size - tailStart)
  const tailView = viewOf(tail)
  let end = tail.length - 22
  while (
    end >= 0 &&
    (tailView.getUint32(end, true) !== 0x06054b50 ||
      end + 22 + tailView.getUint16(end + 20, true) !== tail.length)
  ) {
    end--
  }
  if (end < 0) {
    invalid()
  }
  const count = tailView.getUint16(end + 10, true)
  const size = tailView.getUint32(end + 12, true)
  const offset = tailView.getUint32(end + 16, true)
  if (
    tailView.getUint16(end + 4, true) !== 0 ||
    tailView.getUint16(end + 6, true) !== 0 ||
    tailView.getUint16(end + 8, true) !== count ||
    count === 0xffff ||
    size === 0xffffffff ||
    offset === 0xffffffff ||
    offset + size !== tailStart + end
  ) {
    invalid()
  }
  // 一次读出整个中央目录，在内存里按指针遍历。
  // 早期实现按条目碎片读取（每条约 3 次 file.slice），Android SAF 的 content://
  // 每次小读都要一次 binder 往返，几千条目就会卡到 90 秒以上。
  const directory = await readBytes(file, offset, size)
  const view = viewOf(directory)
  const entries: Entry[] = []
  const paths = new Set<string>()
  let cursor = 0
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > size) {
      invalid()
    }
    if (view.getUint32(cursor, true) !== 0x02014b50) {
      invalid()
    }
    const flags = view.getUint16(cursor + 8, true)
    const method = view.getUint16(cursor + 10, true)
    const compressedSize = view.getUint32(cursor + 20, true)
    const entrySize = view.getUint32(cursor + 24, true)
    const nameLength = view.getUint16(cursor + 28, true)
    const extraLength = view.getUint16(cursor + 30, true)
    const next = cursor + 46 + nameLength + extraLength + view.getUint16(cursor + 32, true)
    const entryOffset = view.getUint32(cursor + 42, true)
    // 只允许 deflate 选项、data descriptor 与 UTF-8 标志。
    if (
      flags & ~0x80e ||
      (method !== 0 && method !== 8) ||
      compressedSize === 0xffffffff ||
      entrySize === 0xffffffff ||
      (method === 0 && compressedSize !== entrySize) ||
      entryOffset >= offset ||
      view.getUint16(cursor + 34, true) !== 0 ||
      ((view.getUint32(cursor + 38, true) >>> 16) & 0xf000) === 0xa000 ||
      next > size
    ) {
      invalid()
    }
    const name = directory.slice(cursor + 46, cursor + 46 + nameLength)
    const path = decodePath(name, flags)
    // 目录和同名文件也不能互相覆盖。
    const identity = path.endsWith('/') ? path.slice(0, -1) : path
    if (paths.has(identity) || (path.endsWith('/') && entrySize !== 0)) {
      invalid()
    }
    paths.add(identity)
    checkExtra(directory.subarray(cursor + 46 + nameLength, cursor + 46 + nameLength + extraLength))
    entries.push({
      path,
      name,
      flags,
      method,
      crc: view.getUint32(cursor + 16, true),
      compressedSize,
      size: entrySize,
      offset: entryOffset,
      extraLength,
    })
    cursor = next
  }
  if (cursor !== size) {
    invalid()
  }
  return { entries: entries.sort((a, b) => a.offset - b.offset), offset }
}

type Directory = { entries: Entry[]; offset: number }

// 同一次导入里 check / scan / import 会三次读取同一个 File；目录只解析一次。
const directories = new WeakMap<File, Promise<Directory>>()

const cachedDirectory = (file: File): Promise<Directory> => {
  let pending = directories.get(file)
  if (!pending) {
    pending = readDirectory(file)
    directories.set(file, pending)
    pending.catch(() => directories.delete(file))
  }
  return pending
}

const readEntryOffset = async (file: File, entry: Entry, boundary: number) => {
  if (entry.offset + 30 > boundary) {
    invalid()
  }
  // 中央目录已经给出文件名与扩展字段长度，正常情况下一次读完「本地头 + 文件名 + extra」。
  // 只有本地字段长度与中央目录不一致时才退回分步读取。
  const combined = 30 + entry.name.length + entry.extraLength
  let header: Uint8Array | null =
    entry.offset + combined <= boundary ? await readBytes(file, entry.offset, combined) : null
  if (header && viewOf(header).getUint16(28, true) !== entry.extraLength) {
    header = null
  }
  if (!header) {
    const local = viewOf(await readBytes(file, entry.offset, 30))
    const nameLength = local.getUint16(26, true)
    const extraLength = local.getUint16(28, true)
    if (entry.offset + 30 + nameLength + extraLength > boundary) {
      invalid()
    }
    header = await readBytes(file, entry.offset, 30 + nameLength + extraLength)
  }
  const view = viewOf(header)
  const nameLength = view.getUint16(26, true)
  const extraLength = view.getUint16(28, true)
  const start = entry.offset + 30 + nameLength + extraLength
  const end = start + entry.compressedSize
  if (
    view.getUint32(0, true) !== 0x04034b50 ||
    view.getUint16(6, true) !== entry.flags ||
    view.getUint16(8, true) !== entry.method ||
    nameLength !== entry.name.length ||
    end > boundary
  ) {
    invalid()
  }
  for (const [position, expected] of [
    [14, entry.crc],
    [18, entry.compressedSize],
    [22, entry.size],
  ]) {
    const actual = view.getUint32(position, true)
    if (actual !== expected && (!(entry.flags & 8) || actual !== 0)) {
      invalid()
    }
  }
  const metadata = header.subarray(30)
  if (entry.name.some((byte, index) => byte !== metadata[index])) {
    invalid()
  }
  checkExtra(metadata.subarray(nameLength))
  if (entry.flags & 8) {
    if (end + 12 > boundary) {
      invalid()
    }
    const descriptor = viewOf(await readBytes(file, end, Math.min(16, boundary - end)))
    const shift = descriptor.getUint32(0, true) === 0x08074b50 ? 4 : 0
    if (
      shift + 12 > descriptor.byteLength ||
      descriptor.getUint32(shift, true) !== entry.crc ||
      descriptor.getUint32(shift + 4, true) !== entry.compressedSize ||
      descriptor.getUint32(shift + 8, true) !== entry.size
    ) {
      invalid()
    }
  }
  return start
}

export type ArchiveEntry = {
  path: string
  size: number
  stream: AsyncIterable<Uint8Array>
}

export type ReadArchiveOptions = {
  /** 只读取这些路径；清单扫描可直接跳过其他条目，避免解压整个大 ZIP。 */
  onlyPaths?: ReadonlySet<string>
  /**
   * 返回 false 的条目会被真正跳过：不读本地头、不解压、不校验 CRC。
   * 未勾选的会话、关闭图片后的附件都走这条路径，成本与 ZIP 大小无关。
   */
  consume?: (path: string) => boolean
  /** 开始读取前回报本次真正会读取的条目数与压缩字节数，供进度条使用。 */
  onPlan?: (plan: { entries: number; bytesTotal: number }) => void
  /** 每读完一个条目回报压缩字节数，用于显示“整个 ZIP 读到哪里了”。 */
  onBytes?: (compressedBytes: number) => void
  /**
   * 单个条目损坏（本地头/长度/CRC 不符）时只跳过并回调，不中断整包读取。
   * 导入用它尽量抢救可用会话：一张坏图不再让整次导入失败。
   * 调用方仍需自行消费条目；文件本身不可读（非 ArchiveError）不会吞掉。
   */
  tolerant?: boolean
  onEntryError?: (path: string, error: unknown) => void
}

/**
 * 按条目在文件中的物理顺序逐条、逐块解压，跳过目录条目。
 * 调用方必须消费完当前条目的数据，再请求下一个条目。
 */
export async function* readArchive(
  file: File,
  options: ReadArchiveOptions = {}
): AsyncGenerator<ArchiveEntry> {
  const { onlyPaths, consume, onPlan, onBytes, tolerant, onEntryError } = options
  const directory = await cachedDirectory(file)
  const wanted = (path: string) =>
    !path.endsWith('/') &&
    (!onlyPaths || onlyPaths.has(path)) &&
    (consume === undefined || consume(path))
  if (onPlan) {
    let bytesTotal = 0
    let entries = 0
    for (const entry of directory.entries) {
      if (wanted(entry.path)) {
        bytesTotal += entry.compressedSize
        entries += 1
      }
    }
    onPlan({ entries, bytesTotal })
  }
  for (const [index, entry] of directory.entries.entries()) {
    if (!wanted(entry.path)) {
      continue
    }
    const boundary = directory.entries[index + 1]?.offset ?? directory.offset
    let start: number
    try {
      start = await readEntryOffset(file, entry, boundary)
    } catch (error) {
      // 结构损坏的条目在容错模式下只跳过，交给调用方记录；文件本身不可读仍要向上抛。
      if (tolerant && error instanceof ArchiveError) {
        onEntryError?.(entry.path, error)
        continue
      }
      throw error
    }
    let completed = false
    let broken = false
    const stream = async function* (): AsyncGenerator<Uint8Array> {
      try {
        let written = 0
        let crc = 0xffffffff
        const pending: Uint8Array[] = []
        const append = (chunk: Uint8Array) => {
          written += chunk.length
          if (written > entry.size) {
            invalid()
          }
          for (const byte of chunk) {
            crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff]
          }
          if (chunk.length) {
            pending.push(chunk)
          }
        }
        const inflate = entry.method === 8 ? new Inflate(append) : null
        for (let offset = 0; offset < entry.compressedSize; offset += READ_CHUNK_BYTES) {
          const chunk = await readBytes(
            file,
            start + offset,
            Math.min(READ_CHUNK_BYTES, entry.compressedSize - offset)
          )
          if (!inflate) {
            append(chunk)
            yield* pending.splice(0)
            continue
          }
          for (let cursor = 0; cursor < chunk.length; cursor += INFLATE_CHUNK_BYTES) {
            const end = Math.min(cursor + INFLATE_CHUNK_BYTES, chunk.length)
            inflate.push(chunk.subarray(cursor, end), offset + end === entry.compressedSize)
            // yield 暂停解压，等待调用方完成异步写入；不缓存整个条目。
            yield* pending.splice(0)
          }
        }
        if (inflate && entry.compressedSize === 0) {
          inflate.push(new Uint8Array(), true)
          yield* pending.splice(0)
        }
        if (written !== entry.size || (crc ^ 0xffffffff) >>> 0 !== entry.crc) {
          invalid()
        }
        completed = true
      } catch (error) {
        broken = true
        throw error
      }
    }
    yield { path: entry.path, size: entry.size, stream: stream() }
    if (!completed && !(tolerant && broken)) {
      invalid()
    }
    if (completed) {
      onBytes?.(entry.compressedSize)
    }
  }
}

/** 读出整个条目：会话 JSON 需要完整解析，图片需要识别类型后整张保存。 */
export const readEntry = async (entry: ArchiveEntry): Promise<Blob> => {
  const parts: Blob[] = []
  for await (const chunk of entry.stream) {
    parts.push(new Blob([chunk as Uint8Array<ArrayBuffer>]))
  }
  return new Blob(parts)
}

/** 读出并丢弃一个条目的内容（调用方确实要读完但不需要数据时使用，会校验 CRC）。 */
export const skipEntry = async (entry: ArchiveEntry): Promise<void> => {
  const reader = entry.stream[Symbol.asyncIterator]()
  while (!(await reader.next()).done) {
    // 丢弃数据。
  }
}
