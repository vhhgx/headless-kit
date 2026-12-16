import { check, uuid } from '../shared/store.js'
import type { InputPart } from './provider.js'
export interface Attachment {
  id: string
  name: string
  mimeType: string
  size: number
  createdAt: number
  storageKey?: string
  providerFileId?: string
  // Resolved input for inline attachments only. Uploaded objects use a key.
  part?: InputPart
}
export interface FileParser {
  extensions: string[]
  parse: (file: File, signal: AbortSignal) => Promise<InputPart> | InputPart
}
export interface AttachmentOptions {
  maxBytes?: number
  maxFiles?: number
  maxTotalBytes?: number
  vision?: boolean
  pdf?: boolean
  parsers?: FileParser[]
  upload?: (
    file: File,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ) => Promise<{ storageKey: string; providerFileId?: string }>
  resolve?: (attachment: Attachment, signal: AbortSignal) => Promise<InputPart>
  remove?: (key: string) => Promise<void>
}
async function dataURL(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let data = ''
  for (let i = 0; i < bytes.length; i += 24576)
    data += btoa(String.fromCharCode(...bytes.subarray(i, i + 24576)))
  return 'data:' + file.type + ';base64,' + data
}
export function createAttachments(opts: AttachmentOptions = {}) {
  const parsers = [...(opts.parsers ?? [])]
  function registerParser(parser: FileParser) {
    parsers.unshift(parser)
    return () => {
      const i = parsers.indexOf(parser)
      if (i >= 0) parsers.splice(i, 1)
    }
  }
  function validate(files: readonly { size: number }[]) {
    check(files.length <= (opts.maxFiles ?? 5), 'too_many_files')
    check(
      files.every((f) => f.size > 0 && f.size <= (opts.maxBytes ?? 10 * 1024 * 1024)),
      'invalid_file_size',
    )
    check(
      files.reduce((n, f) => n + f.size, 0) <= (opts.maxTotalBytes ?? 20 * 1024 * 1024),
      'files_too_large',
    )
  }
  async function upload(
    file: File,
    signal = new AbortController().signal,
    onProgress: (fraction: number) => void = () => {},
  ) {
    validate([file])
    signal.throwIfAborted()
    const item: Attachment = {
      id: uuid(),
      name: file.name,
      mimeType: file.type,
      size: file.size,
      createdAt: Date.now(),
    }
    const ext = file.name.split('.').at(-1)!.toLowerCase()
    const parser = parsers.find((p) => p.extensions.includes(ext))
    onProgress(0)
    if (parser) item.part = await parser.parse(file, signal)
    else if (opts.upload) {
      const ref = await opts.upload(file, signal, onProgress)
      item.storageKey = ref.storageKey
      item.providerFileId = ref.providerFileId
      check(item.providerFileId || opts.resolve, 'missing_file_resolver')
    } else if (
      file.type.startsWith('text/') ||
      [
        'js',
        'html',
        'ts',
        'tsx',
        'jsx',
        'vue',
        'py',
        'css',
        'json',
        'csv',
        'log',
        'txt',
        'md',
        'yaml',
        'xml',
        'yml',
      ].includes(ext)
    ) {
      item.part = { type: 'text', text: await file.text() }
    } else if (opts.vision && /^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
      item.part = { type: 'image_url', image_url: { url: await dataURL(file) } }
    } else if (opts.pdf && file.type === 'application/pdf') {
      item.part = { type: 'file', file: { filename: file.name, file_data: await dataURL(file) } }
    } else throw new Error('Unsupported attachment: ' + file.name)
    signal.throwIfAborted()
    onProgress(1)
    return item
  }
  async function resolve(item: Attachment, signal: AbortSignal): Promise<InputPart> {
    signal.throwIfAborted()
    if (item.providerFileId) return { type: 'file', file: { file_id: item.providerFileId } }
    if (item.part) return item.part
    check(opts.resolve, 'missing_file_resolver')
    return opts.resolve(item, signal)
  }
  async function remove(item: Attachment) {
    if (item.storageKey) await opts.remove?.(item.storageKey)
  }
  return { registerParser, validate, upload, resolve, remove }
}

// For compatible Files APIs. Keep service credentials on the host server.
export function fileService(opts: {
  endpoint: string
  apiKey?: string
  purpose?: string
  fetch?: typeof fetch
  headers?: HeadersInit
  accept?: string[]
}): Pick<AttachmentOptions, 'upload' | 'remove'> {
  const request = opts.fetch ?? globalThis.fetch
  const endpoint = opts.endpoint.replace(/\/+$/, '')
  const headers = new Headers(opts.headers)
  if (opts.apiKey) headers.set('Authorization', 'Bearer ' + opts.apiKey)
  headers.delete('Content-Type')
  return {
    async upload(file, signal) {
      check(!opts.accept || opts.accept.includes(file.type), 'unsupported_type')
      const body = new FormData()
      body.append('purpose', opts.purpose ?? 'user_data')
      body.append('file', file)
      const res = await request(endpoint, { method: 'POST', body, signal, headers, redirect: 'error' })
      check(res.ok, 'upload_failed', 'File API HTTP ' + res.status)
      const { id } = await res.json()
      check(typeof id === 'string' && id.length > 0, 'invalid_file_id')
      return { storageKey: id, providerFileId: id }
    },
    async remove(id) {
      check(/^[a-zA-Z0-9_-]+$/.test(id), 'invalid_file_id')
      const res = await request(endpoint + '/' + encodeURIComponent(id), {
        headers,
        method: 'DELETE',
        redirect: 'error',
      })
      check(res.ok || res.status === 404, 'delete_failed')
    },
  }
}
