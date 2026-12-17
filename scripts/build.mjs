import { cp, rm, readFile, mkdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
await rm('.build', { recursive: true, force: true })
execFileSync('tsc', ['-p', 'tsconfig.build.json'], { stdio: 'inherit' })
const units = {
  todo: ['task-core', 'task-ui'],
  kanban: ['task-core', 'task-ui'],
  agent: ['window-core'],
}
for (const [pkg, deps] of Object.entries(units)) {
  const dir = 'packages/' + pkg
  const dest = dir + '/dist'
  await rm(dest, { recursive: true, force: true })
  await mkdir(dest)
  for (const name of [pkg, 'shared', ...deps]) {
    await cp('.build/' + name, dest + '/' + name, { recursive: true, force: true })
  }
  if (deps.includes('task-ui'))
    await writeFile(
      dest + '/style.css',
      (await readFile(dir + '/style.css', 'utf8')) +
        '\n' +
        (await readFile('packages/task-ui/style.css', 'utf8')),
    )
  const manifest = JSON.parse(await readFile(dir + '/package.json', 'utf8'))
  for (const entry of Object.values(manifest.exports)) {
    for (const file of typeof entry === 'string' ? [entry] : Object.values(entry))
      await readFile(dir + '/' + file)
  }
}
