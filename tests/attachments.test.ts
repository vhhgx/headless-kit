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
