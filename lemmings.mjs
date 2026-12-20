#!/usr/bin/env node
import { act, brief, create } from './.lemmings/engine/work.mjs'
import { config, verify } from './.lemmings/engine/checks.mjs'
import { doctor, install } from './.lemmings/engine/install.mjs'
import { locked } from './.lemmings/engine/files.mjs'
import { memory } from './.lemmings/engine/learning.mjs'
import { queue, importIssue, drive } from './.lemmings/engine/queue.mjs'
import { scout } from './.lemmings/engine/scout.mjs'

const [cmd,...args] = process.argv.slice(2)
function main() {
  switch(cmd) {
    case undefined: case 'help': case '--help':
      console.log([
        'Lemmings | node lemmings.mjs ACTION ...',
        'install DIRECTORY [codex,opencode,claude|portable] [--dry-run]   doctor   check',
        'new ID [feature|bug|refactor|docs] [tag,tag] [light|ordinary|high]',
        'issue OWNER/REPO#N ID [kind] [tags] [risk]   queue   drive ID LIMIT -- worker args',
        'scout status | sync | brief FOCUS | run FOCUS | tick | watch',
        'scout run FOCUS [--publish OWNER/REPO] (--report FILE | -- worker args)',
        'scout tick|watch [--publish OWNER/REPO] -- worker args   See .lemmings/practices/scout.md',
        'brief ID   lessons [tag,tag]   retire ID KEY REASON   note ID TEXT   amend ID REASON',
        'plan-review ID PHASE EVIDENCE   approve ID PHASE DECISION   batch ID COUNT AUTHORISATION',
        'start ID COUNTEREXAMPLE   red ID OBSERVATION   release ID DECISION   green ID [NOTE]',
        'review ID REPORT.json   retry ID REASON   extend ID DECISION   finish ID',
        'converge ID REPORT.json   retro ID REPORT.json',
        'See .lemmings/team.md and .lemmings/practices/runner.md for the contract.'
      ].join('\n'))
      return
    case 'install': return install(args[0],args[1]==='--dry-run'?undefined:args[1],args.includes('--dry-run'))
    case 'doctor': return {...doctor(),required:config().required,scout:scout(['status']).config}
    case 'check': return locked(verify)
    case 'brief': return brief(args[0])
    case 'lessons': return memory(args[0]?.split(','))
    case 'queue': return queue()
    case 'scout': return scout(args)
    case 'drive': return drive(args)
    case 'new': return locked(()=>create(args))
    case 'issue': return locked(()=>importIssue(args))
    default: return locked(()=>act(cmd,args))
  }
}
try {
  const result = main()
  if (result) console.log(JSON.stringify(result,null,2))
} catch(error) {
  console.error('Lemmings: '+error.message)
  process.exitCode=1
}
