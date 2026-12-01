import {encodings,separators,MAX_FILE_BYTES,number} from './sample.mjs'
const {default:t}=await import('./'+document.documentElement.lang+'.mjs')
const $=id=>document.getElementById(id)
const title=document.title
let file,worker,info,url,name,start,version=0
const root=()=>navigator.storage.getDirectory()
async function remove(n) {
  if(!n || !navigator.storage?.getDirectory) return
  for(let attempt=0;;attempt++) {
    try {await (await root()).removeEntry(n);return}
    catch(e) {
      if(['NotFoundError','SecurityError','NotSupportedError','NotAllowedError'].includes(e.name)) return
      if(attempt===5 || !['InvalidStateError','NoModificationAllowedError'].includes(e.name)) throw e
      await new Promise(resolve=>setTimeout(resolve,25*2**attempt))
    }
  }
}
// Hold a per-tab lock so cleanup can identify abandoned results without touching live downloads.
const owner=crypto.randomUUID()
const lock=n=>'dc-output-'+n
navigator.locks?.request(lock(owner),()=>new Promise(()=>{}))
async function sweep() {
  if(!navigator.storage?.getDirectory || !navigator.locks) return
  const dir=await root()
  for await(const n of dir.keys()) if(/^dc-[\da-f-]{36}-\d+\.csv$/.test(n))
    await navigator.locks.request(lock(n.slice(3,39)),{ifAvailable:true},async held=>{if(held) await remove(n)})
}
const initial=sweep().catch(()=>{})
const option=(select,value,label)=>select.add(new Option(label,value))
encodings.forEach(v=>option($('encoding'),v,v))
for(const id of ['separator','output']) separators.forEach(v=>option($(id),v,v==='\t'?t.tab:v))
function stop() {
  version++
  worker?.terminate();worker=null
  document.title=title
  if(url) URL.revokeObjectURL(url)
  url=null
  $('toast').hidden=true;$('error').hidden=true
  $('settings').disabled=false
  const old=name;name=null
  return remove(old)
}
function error(msg) {
  stop().catch(()=>{})
  const [key,...detail]=String(msg).split('|')
  const known=Object.hasOwn(t,key)
  $('error').textContent=(known?t[key]:t.fail)+(known && detail.length?' '+(key==='memory'?t[detail[0]]:detail.join('|')):'')
  $('error').hidden=false;$('error').focus()
}
function opts() {
  return Object.fromEntries([...['header','trim','skipEmpty','bom','dedupe'].map(k=>[k,$(k).checked]),...['head','tail'].map(k=>[k,Math.max(0,Math.floor(+$(k).value||0))])])
}
function cell(parent,tag,text) {const el=document.createElement(tag);el.textContent=text;parent.append(el);return el}
function render() {
  $('settings').hidden=false
  $('encoding').value=info.encoding;$('separator').value=info.separator
  const table=$('preview');table.replaceChildren()
  const tr=table.createTHead().insertRow()
  info.names.forEach(v=>cell(tr,'th',v))
  const body=table.createTBody()
  info.rows.forEach(row=>{const r=body.insertRow();row.forEach(v=>cell(r,'td',v))})
  $('columns').replaceChildren()
  info.columns.forEach((c,i)=>{
    c.name=info.names[i]
    const box=cell($('columns'),'details','')
    const summary=cell(box,'summary','')
    const area=cell(box,'div','');area.className='column'
    function select(key,values,labels) {
      const label=cell(area,'label',t[key])
      const s=cell(label,'select','')
      values.forEach((v,j)=>option(s,v,labels?labels[j]:t[v]))
      s.value=c[key]||values[0];c[key]=s.value
      s.onchange=()=>{c[key]=s.value;update()}
      return s
    }
    select('decimal',['.',','],['.',','])
    const fill=select('fill',['none','fixed','mean','median','mode','min','max'])
    const fixed=cell(area,'label',t.fixed),input=cell(fixed,'input','')
    input.oninput=()=>{c.value=input.value}
    select('casing',['none','upper','lower'])
    function update(){
      const vals=info.rows.map(r=>r[i]?.trim()).filter(Boolean)
      const numeric=vals.length && vals.every(v=>Number.isFinite(number(v,c.decimal)))
      const counts=new Map()
      for(const v of vals){const n=Math.min(100,v.split(c.decimal)[1]?.length||0);counts.set(n,(counts.get(n)||0)+1)}
      c.digits=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]||0
      for(const opt of fill.options) opt.disabled=!numeric && ['mean','median','min','max'].includes(opt.value)
      if(fill.selectedOptions[0]?.disabled) fill.value=c.fill='none'
      fixed.hidden=c.fill!=='fixed'
      summary.textContent=c.name+' · '+t[numeric?'numeric':c.type==='date'?'date':'text']+' · '+t.empty+' '+c.empty
    }
    update()
  })
}
async function launch(kind,o) {
  const cleanUp=stop(),v=version
  try {
    await Promise.all([initial,cleanUp])
    if(v!==version) return
    if(!file || file.size>MAX_FILE_BYTES) return error('tooLarge')
    worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'})
    worker.onerror=()=>{if(version===v)error('fail')}
    worker.onmessage=async({data:d})=>{
      if(v!==version)return
      try {
        if(d.kind==='error') return error(d.error)
        if(d.kind==='sample') {info=d.info;render();worker.terminate();return}
        if(d.kind==='progress'){
          document.title=d.percent+'% · Data Cleaner'
          $('status').textContent=t[d.phase]+' '+d.percent+'% · '+t.read+' '+d.rows+(d.eta===null?'':' · '+t.eta+' '+d.eta+' s');return
        }
        const blob=d.blob || await (await (await root()).getFileHandle(name)).getFile()
        if(v!==version)return
        worker.terminate();worker=null;document.title=title
        url=URL.createObjectURL(blob)
        const a=$('download');a.href=url;a.download=(file.name||'data').replace(/\.[^.]*$/,'')+'-clean.csv'
        a.hidden=false;$('close').hidden=false;$('cancel').hidden=true;$('notify').hidden=true;$('settings').disabled=false
        const r=d.report
        $('status').textContent=[t.done,...['read','written','duplicates','skipped','extra','short'].map(k=>t[k]+' '+r[k]),t.size+' '+d.size+' B',t.time+' '+((performance.now()-start)/1000).toFixed(1)+' s',...r.filled.map((n,i)=>info.names[i]+' · '+t.filled+' '+n)].join('\n')
        if(document.hidden && globalThis.Notification?.permission==='granted') try{new Notification(t.done).onclick=()=>window.focus()}catch{}
      } catch {error('fail')}
    }
    if(kind==='clean') name='dc-'+owner+'-'+v+'.csv'
    $('settings').disabled=true;$('toast').hidden=false
    $('cancel').hidden=false;$('close').hidden=true;$('download').hidden=true
    $('notify').hidden=kind!=='clean'|| !globalThis.Notification || Notification.permission==='denied'
    $('status').textContent=t.analysis;start=performance.now();document.title='0% · Data Cleaner'
    if(kind==='sample'){
      const receive=worker.onmessage
      worker.onmessage=e=>{if(v===version){$('settings').disabled=false;$('toast').hidden=true;document.title=title;receive(e)}}
    }
    worker.postMessage({kind,file,o,name})
  }catch{if(v===version)error('fail')}
}
function choose(f,pasted=false){
  if(!f)return
  $('settings').hidden=true
  if(!pasted && !/\.(csv|tsv|txt)$/i.test(f.name)) return error('format')
  file=f;$('output').value=''
  launch('sample',opts())
}
$('file').onchange=e=>choose(e.target.files[0])
$('drop').ondragover=e=>e.preventDefault()
$('drop').ondrop=e=>{e.preventDefault();choose(e.dataTransfer.files[0])}
$('use').onclick=()=>{const f=new Blob([$('paste').value]);if(f.size>1e7)error('pasteLimit');else choose(f,true)}
for(const k of ['encoding','separator','header','head','skipEmpty','trim']) $(k).onchange=()=>launch('sample',{...opts(),encoding:$('encoding').value,separator:$('separator').value})
$('run').onclick=()=>launch('clean',{...opts(),encoding:info.encoding,separator:info.separator,estimate:info.estimate,columns:info.columns,output:$('output').value||info.separator})
$('cancel').onclick=$('close').onclick=()=>stop().catch(()=>error('fail'))
$('notify').onclick=async()=>{$('notify').hidden=true;await Notification.requestPermission()}
