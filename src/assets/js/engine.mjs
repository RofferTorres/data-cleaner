import {Parser,csv} from './parser.mjs'
import {HashTable} from './hash.mjs'
import {number,MEMORY,MAX_FILE_BYTES} from './sample.mjs'

const modesLimit=2000000
function statistic(c,estimate) {
  let n=0,value=0
  let values=c.fill==='median'?new Float64Array(Math.max(1,estimate)):null
  const counts=c.fill==='mode'?new Map():null
  return {
    add(s) {
      if(!s) return
      if(counts) {
        counts.set(s,(counts.get(s)||0)+1)
        if(counts.size>modesLimit) throw Error('modeLimit|'+c.name)
        return
      }
      const x=number(s,c.decimal)
      if(!Number.isFinite(x)) return
      if(values) {
        if(n===values.length) { const larger=new Float64Array(n*2); larger.set(values); values=larger }
        values[n]=x
      } else if(c.fill==='min') value=n?Math.min(value,x):x
      else if(c.fill==='max') value=n?Math.max(value,x):x
      else value+=x
      n++
    },
    finish() {
      if(counts) {
        let best='', high=0
        for(const [s,k] of counts) if(k>high) { high=k; best=s }
        return best
      }
      if(!n) return ''
      if(values) {
        values.subarray(0,n).sort()
        value=(values[(n-1)>>1]+values[n>>1])/2
        values=null
      } else if(c.fill==='mean') value/=n
      return value.toFixed(c.digits).replace('.',c.decimal)
    }
  }
}

export async function clean(file,o,write,progress=()=>{}) {
  if(file.size>MAX_FILE_BYTES) throw Error('tooLarge')
  const capacity=2**Math.ceil(Math.log2(Math.max(16,o.estimate/.7)))
  let bytes=Math.min(o.tail||0,o.estimate)*(64+o.columns.length*40+2*file.size/Math.max(1,o.estimate))
  if(bytes>MEMORY) throw Error('memory|tail')
  bytes+=o.dedupe?capacity*8:0
  if(bytes>MEMORY) throw Error('memory|dedupe')
  for(const c of o.columns) {
    bytes+=c.fill==='median'?o.estimate*8:c.fill==='mode'?Math.min(o.estimate,modesLimit)*96:0
    if(bytes>MEMORY) throw Error('memory|'+c.fill)
  }
  const stats=o.columns.map(c=>['mean','median','mode','min','max'].includes(c.fill)?statistic(c,o.estimate):null)
  const report={read:0,written:0,skipped:0,duplicates:0,extra:0,short:0,filled:o.columns.map(()=>0)}
  const encoder=new TextEncoder()
  let batch='',hash
  const flush=()=>{if(batch) write(encoder.encode(batch)); batch=''}
  const output=s=>{batch+=s+'\r\n'; if(batch.length>=2097152) flush(); report.written++}
  async function pass(analysis) {
    let count=0,width,bytesRead=0,tail=[],cursor=0
    const process=row=>{
      if(o.trim) for(let i=0;i<row.length;i++) row[i]=row[i].trim()
      if(o.skipEmpty && row.every(v=>!v)) { if(!analysis) report.skipped++; return }
      if(width===undefined) {
        width=row.length
        if(o.header) {if(!analysis) output(csv(row,o.output)); return}
      }
      if(!analysis && row.length!==width) report[row.length>width?'extra':'short']++
      for(let i=0;i<Math.min(row.length,o.columns.length);i++) {
        const c=o.columns[i]
        if(analysis) {stats[i]?.add(row[i]); continue}
        if(!row[i] && c.value && c.fill && c.fill!=='none') {row[i]=c.value; report.filled[i]++}
        if(c.casing==='upper') row[i]=row[i].toUpperCase()
        else if(c.casing==='lower') row[i]=row[i].toLowerCase()
      }
      if(analysis) return
      const line=csv(row,o.output)
      if(hash && !hash.unique(line)) report.duplicates++
      else output(line)
    }
    const parser=new Parser(o.separator,row=>{
      count++
      if(count<=o.head) {if(!analysis) report.skipped++; return}
      if(!o.tail) return process(row)
      if(tail.length<o.tail) {tail.push(row);return}
      const oldest=tail[cursor]; tail[cursor]=row; cursor=(cursor+1)%tail.length
      process(oldest)
    })
    const stream=file.stream().pipeThrough(new TransformStream({transform(chunk,controller){bytesRead+=chunk.byteLength;controller.enqueue(chunk)}})).pipeThrough(new TextDecoderStream(o.encoding))
    const reader=stream.getReader()
    try {
      while(true) { const {done,value}=await reader.read(); if(done) break; parser.push(value); progress(analysis?'analysis':'cleaning',bytesRead,count) }
      parser.finish()
    } finally {await reader.cancel(); reader.releaseLock()}
    if(!analysis) {report.read=count;report.skipped+=tail.length}
  }
  if(stats.some(Boolean)) {
    await pass(true)
    o={...o,columns:o.columns.map((c,i)=>stats[i]?{...c,value:stats[i].finish()}:c)}
  }
  if(o.dedupe) hash=new HashTable(capacity)
  if(o.bom) batch='\ufeff'
  await pass(false); flush()
  return report
}
