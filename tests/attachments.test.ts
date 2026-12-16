import { it, expect, vi } from 'vitest'
import { createAttachments } from '../packages/agent/attachments.js'
it('handles text, native image and PDF, bounds and custom formats', async () => {
  const a = createAttachments({ vision: true, pdf: true, maxBytes: 16 })
  expect((await a.upload(new File(['data'], 'a.csv'))).part).toEqual({ type: 'text', text: 'data' })
  expect((await a.upload(new File(['ab'], 'a.png', { type: 'image/png' }))).part).toMatchObject({
    image_url: { url: 'data:image/png;base64,YWI=' },
  })
  expect((await a.upload(new File(['ab'], 'a.pdf', { type: 'application/pdf' }))).part?.type).toBe(
    'file',
  )
  const off = a.registerParser({ extensions: ['docx'], parse: () => ({ type: 'text', text: 'ok' }) })
  const file = new File(['...'], 'a.docx')
  expect((await a.upload(file)).part).toMatchObject({ text: 'ok' })
  off()
  await expect(a.upload(file)).rejects.toThrow('Unsupported')
  await expect(a.upload(new File(['x'.repeat(20)], 'a.md'))).rejects.toThrow('file_size')
})
it('keeps uploaded data outside session storage', async () => {
  const remove = vi.fn()
  const a = createAttachments({
    upload: async () => ({ storageKey: 'file', providerFileId: 'ref' }),
    remove,
  })
  const f = await a.upload(new File(['a'], 'a.pdf'))
  expect(f.part).toBeUndefined()
  expect(await a.resolve(f, new AbortController().signal)).toMatchObject({ file: { file_id: 'ref' } })
  await a.remove(f)
  expect(remove).toHaveBeenCalledWith('file')
})
it('uses multipart provider upload and sends only the provider id with chat', async () => {
  const { fileService } = await import('../packages/agent/attachments.js')
  const { createAgent } = await import('../packages/agent/index.js')
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: 'file-1' }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'ok' } }] }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  const a = await createAgent({
    storage: false,
    model: 'demo',
    fetch,
    baseURL: '/v1',
    attachments: fileService({ endpoint: '/v1/files', fetch }),
  })
  const file = await a.attachments.upload(new File(['pdf'], 'a.pdf', { type: 'application/pdf' }))
  await a.send({ attachments: [file] })
  expect(fetch.mock.calls[0][1].body.get('file').name).toBe('a.pdf')
  expect(JSON.parse(fetch.mock.calls[1][1].body).messages.at(-1).content).toEqual([
    { type: 'file', file: { file_id: 'file-1' } },
  ])
  await a.attachments.remove(file)
  expect(fetch.mock.calls[2][0]).toBe('/v1/files/file-1')
})
