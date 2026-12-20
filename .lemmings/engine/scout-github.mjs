import { spawnSync } from 'node:child_process'
import { git, requireThat } from './files.mjs'

export function origin() {
  const url = git('remote','get-url','origin').trim()
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url)
  requireThat(match,'Scout needs a github.com origin without embedded credentials')
  return match[1]
}

function gh(args, body) {
  const result = spawnSync('gh',['api','--hostname','github.com',...args],{
    encoding:'utf8',shell:false,timeout:120000,maxBuffer:64*1024*1024,
    input:body && JSON.stringify(body),env:{...process.env,GH_PROMPT_DISABLED:'1'}
  })
  requireThat(result.status===0,result.error?.message || result.stderr || 'GitHub request failed')
  return JSON.parse(result.stdout)
}

const marker = /<!-- lemmings:scout:v1 (\{[^\n]+\}) -->\s*$/
function identity(issue,viewer) {
  if (issue.pull_request || issue.user?.login!==viewer) return
  const match=marker.exec(issue.body || '')
  if (!match) return
  const {rule,path,revision}=JSON.parse(match[1])
  requireThat(typeof rule==='string' && /^[a-z][a-z0-9-]{0,63}$/.test(rule) && typeof path==='string' && path.length<=300
    && typeof revision==='string' && /^[a-f0-9]{40,64}$/.test(revision),'Invalid Scout marker on #'+issue.number)
  return {rule,path,revision}
}

function classify(issue) {
  const has=(...labels)=>issue.labels.some(x=>labels.includes(x.name.toLowerCase()))
  if (has('duplicate','scout:duplicate') || issue.state_reason==='duplicate') return 'duplicate'
  if (has('scout:rejected','invalid','false positive')) return 'rejected'
  if (issue.state==='open') return has('scout:accepted','accepted')?'accepted':'open'
  if (issue.state_reason==='not_planned' || has('wontfix',"won't fix")) return 'declined'
  return issue.state_reason==='completed'?'resolved':'closed'
}

// Fetch the actual closing event. Mentions and linked but unmerged PRs are not fixes.
const detail = `comments(last:6) { nodes { authorAssociation bodyText } }
  timelineItems(last:1,itemTypes:[CLOSED_EVENT]) { nodes { ... on ClosedEvent {
    closer { ... on PullRequest { url title bodyText merged } ... on Commit { url messageHeadline } }
  } } }`

function learn(issue,meta,details) {
  requireThat(details,'Missing feedback for #'+issue.number)
  const outcome=classify(issue)
  const notes=details.comments.nodes.filter(c=>['OWNER','MEMBER','COLLABORATOR'].includes(c.authorAssociation))
    .slice(-2).map(c=>c.bodyText.slice(0,500))
  const closer=details.timelineItems?.nodes.at(-1)?.closer
  const original=issue.body.replace(marker,'').replace(/^Scout found [^\n]*\n+/,'').slice(0,1000)
  const learned={...meta,number:issue.number,title:issue.title,original,outcome,notes}
  if (outcome==='resolved' && (closer?.merged || closer?.messageHeadline)) {
    learned.resolution={url:closer.url,summary:[closer.title,closer.bodyText,closer.messageHeadline].filter(Boolean).join(' ').slice(0,800)}
  }
  return learned
}

export function github(request=gh) {
  function snapshot(repo) {
    const [owner,name]=repo.split('/')
    function query(fields) {
      const q='query($owner:String!,$name:String!){viewer{login} repository(owner:$owner,name:$name){'+fields+'}}'
      const result=request(['graphql','-f','query='+q,'-f','owner='+owner,'-f','name='+name])
      requireThat(!result.errors && result.data?.repository && result.data.viewer?.login,'Incomplete GitHub response')
      return result.data
    }
    const {viewer,repository}=query('nameWithOwner defaultBranchRef { target { oid } }')
    requireThat(repository.nameWithOwner.toLowerCase()===repo.toLowerCase(),'GitHub repository differs from origin')
    const page=request(['repos/'+repo+'/issues?state=all&sort=updated&direction=desc&per_page=100','--paginate','--slurp'])
    requireThat(page.every(Array.isArray),'Expected paginated GitHub issues')
    const items=page.flat()
    const own=items.map(issue=>({issue,meta:identity(issue,viewer.login)})).filter(x=>x.meta)
    const feedback=[]
    for (let i=0;i<own.length;i+=20) {
      const batch=own.slice(i,i+20)
      const fields=batch.map(({issue:{number:n}})=>{
        requireThat(Number.isSafeInteger(n) && n>0,'Invalid issue number')
        return 'i'+n+':issue(number:'+n+'){'+detail+'}'
      })
      const {repository:details}=query(fields.join(' '))
      for (const {issue,meta} of batch) feedback.push(learn(issue,meta,details['i'+issue.number]))
    }
    const existing=items.map(({number,title,state,pull_request})=>({number,title,state,kind:pull_request?'pr':'issue'}))
    return {repo,viewer:viewer.login,head:repository.defaultBranchRef.target.oid,feedback,existing}
  }
  function create(repo,{title,body}) {
    const result=request(['repos/'+repo+'/issues','--method','POST','--input','-'],{title,body})
    requireThat(result.html_url,'Missing GitHub issue URL. Check GitHub before retrying.')
    return result.html_url
  }
  return {snapshot,create}
}
