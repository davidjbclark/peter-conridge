import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { local, requireThat } from './files.mjs'

const source = fileURLToPath(new URL('../../',import.meta.url))
export const hosts = ['codex','claude','opencode']
const team = {
  maya:'Maya, product analyst. Turn a request into observable acceptance examples.',
  ben:'Ben, engineer. Own one assigned change and its tests.',
  tess:'Tess, independent reviewer. Try to falsify the proposed or implemented behaviour.',
  iris:'Iris, architect. Independently review dependencies, compatibility and failure boundaries.',
  scout:'Scout, continuous improvement engineer. Investigate repository gaps and learn from issue outcomes. Read only.'
}

export const routing = [
  '<!-- lemmings:start -->',
  'When the user calls on Alex, Lemmings or a named teammate, read .lemmings/team.md.',
  'Alex coordinates in the main chat. Delegate the requested work to separate named',
  'subagents following .lemmings/roles/ when the team workflow calls for it.',
  'A delegated teammate performs only the assigned job and never starts another team.',
  '<!-- lemmings:end -->'
].join('\n')

export function adapters(selected = hosts) {
  const files = {}
  const skill = [
    '---','name: lemmings',
    'description: Bring Alex and the Lemmings team into a specification, implementation, review or retrospective when asked. Use their shared project workflow.',
    '---','','Read .lemmings/team.md from the project root. Act as Alex and delegate to the named subagents as directed there. Respect a request for one teammate or a read-only answer.',''
  ].join('\n')
  if (selected.some(x=>x==='codex'||x==='opencode')) files['.agents/skills/lemmings/SKILL.md'] = skill
  if (selected.includes('claude')) files['.claude/skills/lemmings/SKILL.md'] = skill
  for (const [name,description] of Object.entries(team)) {
    const prompt = 'Read .lemmings/roles/'+name+'.md in the project root and follow it for this assignment. Do not delegate.'
    if (selected.includes('codex')) files['.codex/agents/'+name+'.toml'] =
      'name = "'+name+'"\ndescription = "'+description+'"\ndeveloper_instructions = "'+prompt+'"\n'
    for (const host of ['claude','opencode']) {
      if (!selected.includes(host)) continue
      const options = host==='opencode' ? ['mode: subagent','permission:','  task: deny',...(name==='ben'?[]:['  edit: deny']),
        ...(name==='scout'?['  bash: deny','  webfetch: deny']:[])] :
        ['name: '+name,...(name==='ben'?[]:[name==='scout'?'tools: Read, Glob, Grep':'tools: Read, Glob, Grep, Bash'])]
      files['.'+host+'/agents/'+name+'.md'] =
        ['---','description: '+description,...options,'---','',prompt,''].join('\n')
    }
  }
  return files
}

export function doctor() {
  const present = []
  for (const [file,expected] of Object.entries(adapters())) {
    const target = local(file)
    if (!fs.existsSync(target)) continue
    requireThat(fs.readFileSync(target,'utf8').replaceAll('\r\n','\n')===expected,'Adapter differs: '+file)
    present.push(file)
  }
  for (const file of ['team.md',...Object.keys(team).map(x=>'roles/'+x+'.md'),'roles/alex.md','practices/retrospective.md','practices/scout.md']) {
    requireThat(fs.existsSync(local('.lemmings/'+file)), 'Missing '+file)
  }
  return {adapters:present,project:'.lemmings/project.json'}
}

// Preflight every destination before writing anything. Only merge short entry points.
export function install(dest,clients=hosts.join(','),dry=false) {
  requireThat(dest,'Supply an existing project directory')
  const root = fs.realpathSync(dest)
  requireThat(fs.statSync(root).isDirectory() && root!==fs.realpathSync(source),'Choose a different project directory')
  const selected = clients==='portable' ? [] : clients.split(',')
  requireThat(selected.every(x=>hosts.includes(x)),'Expected codex,claude,opencode or portable')
  const bundle = adapters(selected)
  for (const folder of ['roles','engine','practices','templates']) {
    const dir = '.lemmings/'+folder
    for (const entry of fs.readdirSync(local(dir,source))) {
      const file = dir+'/'+entry
      bundle[file] = fs.readFileSync(local(file,source),'utf8')
    }
  }
  for (const file of ['lemmings.mjs','.lemmings/team.md']) bundle[file] = fs.readFileSync(local(file,source),'utf8')
  const changes = []
  function put(file,body,marker) {
    const target = local(file,root)
    const exists = fs.existsSync(target)
    const current = exists ? fs.readFileSync(target,'utf8') : ''
    if (marker && current.includes(marker)) return
    if (exists && !marker) {
      if (current.replaceAll('\r\n','\n') === body.replaceAll('\r\n','\n')) return
      throw new Error('Existing file differs, leaving project untouched: '+file)
    }
    const data = marker && current ? '\n\n'+body : body
    changes.push({target,file,data,append:exists})
  }
  for (const [file,body] of Object.entries(bundle)) put(file,body)
  put('AGENTS.md',routing+'\n','<!-- lemmings:start -->')
  if (selected.includes('claude')) put('CLAUDE.md','@AGENTS.md\n','@AGENTS.md')
  put('.gitignore','# Lemmings local files\n.lemmings/local/\n.lemmings/*.lock\n**/*.lemmings-tmp\n','# Lemmings local files')
  if (!fs.existsSync(local('.lemmings/project.json',root))) {
    put('.lemmings/project.json',JSON.stringify({checks:{},required:[],boundaries:[]},null,2)+'\n')
  }
  if (!fs.existsSync(local('.lemmings/scout.json',root))) {
    put('.lemmings/scout.json',fs.readFileSync(local('.lemmings/scout.json',source),'utf8'))
  }
  if (!dry) for (const {target,data,append} of changes) {
    fs.mkdirSync(path.dirname(target),{recursive:true})
    fs.writeFileSync(target,data,{flag:append?'a':'wx'})
  }
  return {root,dry,files:changes.map(c=>c.file),next:'Set the real project checks in .lemmings/project.json. Then run node lemmings.mjs doctor.'}
}
