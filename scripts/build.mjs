import { cp, rm, readFile, mkdir } from 'node:fs/promises'
const units = { todo: ['task-core'], kanban: ['task-core'], agent: ['window-core'] }
for (const [pkg, deps] of Object.entries(units)) {
  const dir = 'packages/' + pkg
  const dest = dir + '/dist'
  await rm(dest, { recursive: true, force: true })
  await mkdir(dest)
  for (const name of [pkg, 'shared', ...deps]) {
    await cp('.build/' + name, dest + '/' + name, { recursive: true, force: true }).catch((err) => {
      if (err.code !== 'ENOENT') throw err
    })
  }
  const manifest = JSON.parse(await readFile(dir + '/package.json', 'utf8'))
  for (const entry of Object.values(manifest.exports)) {
    for (const file of Object.values(entry)) await readFile(dir + '/' + file)
  }
}
