import { execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => !/^npm_config_(?:verify_deps_before_run|npm_globalconfig|_jsr_registry)$/i.test(key),
  ),
)
const root = fileURLToPath(new URL('..', import.meta.url))
const out = join(root, 'artifacts')
mkdirSync(out, { recursive: true })
const temp = mkdtempSync(join(tmpdir(), 'headless-consumer-'))
const modules = {
  todo: `import {createTodo} from '@vhhg/todo'
import {createChecklist} from '@vhhg/todo/checklist'
const todo=createTodo<{stage:string}>()
const task=await todo.tasks.create({title:'hello',meta:{stage:'open'}})
await todo.tasks.complete(task.id)
if(todo.stats().completed!==1||task.meta?.stage!=='open')throw Error('todo')
await createChecklist().add('one')`,
  kanban: `import {createKanban} from '@vhhg/kanban'
const b=createKanban({columns:[{id:'a',title:'a'},{id:'b',title:'b'}]})
const card=await b.cards.create({columnId:'a',title:'card'})
await b.cards.move(card.id,{toColumnId:'b'})
if(b.getCards('b').length!==1)throw Error('kanban')`,
  agent: `import {createAgent,textOf} from '@vhhg/agent'
const chat=await createAgent({storage:false,provider:{async *stream(){yield {type:'text',text:'ok'}}}})
if(textOf(await chat.send('test'))!=='ok')throw Error('agent')`,
}
try {
  for (const [name, code] of Object.entries(modules)) {
    const dir = join(root, 'packages', name)
    const [pack] = JSON.parse(
      execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', out], {
        env,
        cwd: dir,
        encoding: 'utf8',
      }),
    )
    const cwd = join(temp, name)
    mkdirSync(cwd)
    const run = (command, args) => execFileSync(command, args, { env, cwd, stdio: 'inherit' })
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, type: 'module' }))
    run('npm', [
      'install',
      '--no-audit',
      '--no-fund',
      '--offline',
      '--ignore-scripts',
      join(out, pack.filename),
    ])
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    if (
      !readFileSync(join(cwd, 'node_modules', pkg.name, pkg.exports['./style.css']), 'utf8').includes(
        '.hk-' + name,
      )
    )
      throw Error('missing package styles')
    const imports = Object.keys(pkg.exports)
      .filter((k) => !k.endsWith('/components') && !['./react', './vue', './style.css'].includes(k))
      .map((k) => "import '" + pkg.name + k.slice(1) + "'")
      .join('\n')
    writeFileSync(join(cwd, 'index.ts'), imports + '\n' + code)
    run(resolve(root, 'node_modules/.bin/tsc'), [
      '--strict',
      '--target',
      'es2022',
      '--module',
      'nodenext',
      '--noUncheckedSideEffectImports',
      'index.ts',
    ])
    run('node', ['index.js'])
    // Exercise each optional renderer with only its own peer installed.
    const [widget, props, selector] = {
      todo: ['TodoList', '{todo}', 'hk-todo'],
      kanban: ['KanbanBoard', '{board:b}', 'hk-kanban'],
      agent: ['AgentWindow', '{agent:chat}', 'hk-agent'],
    }[name]
    for (const framework of ['vue', 'react']) {
      const peers = framework === 'vue' ? ['vue'] : ['react', 'react-dom']
      for (const peer of peers)
        symlinkSync(join(root, 'node_modules', peer), join(cwd, 'node_modules', peer), 'junction')
      const setup = readFileSync(join(cwd, 'index.js'), 'utf8')
      const render =
        framework === 'vue'
          ? `import {h} from 'vue'
        import {renderToString} from 'vue/server-renderer'
        const html=await renderToString(h(${widget},${props}))`
          : `import {createElement} from 'react'
        import {renderToString} from 'react-dom/server'
        const html=renderToString(createElement(${widget},${props}))`
      writeFileSync(
        join(cwd, 'components.js'),
        setup +
          `
import {${widget}} from '${pkg.name}/${framework}/components'
        ${render}
        if(!html.includes('${selector}')) throw Error('missing ${widget}')`,
      )
      run('node', ['components.js'])
      for (const peer of peers) unlinkSync(join(cwd, 'node_modules', peer))
    }
    console.log(pack.filename, pack.size, 'bytes OK')
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
