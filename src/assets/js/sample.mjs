import {Parser} from './parser.mjs'
export const MAX_FILE_BYTES = 3e9
export const MEMORY = 1.5e9
export const FALLBACK = 1e9
export const encodings = ['utf-8','utf-16le','utf-16be','windows-1252','iso-8859-1','iso-8859-15','windows-1250','windows-1251','shift_jis','gbk','big5','euc-kr']
export const separators = [',',';','\t','|']
export function encoding(bytes, partial) {
  if (bytes[0] === 255 && bytes[1] === 254) return 'utf-16le'
  if (bytes[0] === 254 && bytes[1] === 255) return 'utf-16be'
  if (bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191) return 'utf-8'
  try { new TextDecoder('utf-8',{fatal:true}).decode(bytes,{stream:partial}); return 'utf-8' }
  catch { return 'windows-1252' }
}
export function number(v, decimal) {
  if (!v.trim()) return NaN
  const pattern = decimal === ',' ? /^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/ : /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/
  if (!pattern.test(v.trim())) return NaN
  return Number(v.replaceAll(decimal === ',' ? '.' : ',', '').replace(',', '.'))
}
function column(values) {
  const full = values.map(v=>v.trim()).filter(Boolean)
  const score = d => full.filter(v=>Number.isFinite(number(v,d))).length
  const decimal = score(',') > score('.') ? ',' : '.'
  const counts = Array(101).fill(0)
  for (const v of full) counts[Math.min(100,v.split(decimal)[1]?.length || 0)]++
  const type = full.length && score(decimal) === full.length ? 'numeric' : full.length && full.every(v=>/^\d{4}-\d\d-\d\d$/.test(v)) ? 'date' : 'text'
  return {decimal, digits:counts.indexOf(Math.max(...counts)), type, empty:values.length-full.length}
}
export async function sample(file, o={}) {
  const bytes = new Uint8Array(await file.slice(0,1048576).arrayBuffer())
  const partial = bytes.length < file.size
  const enc = o.encoding || encoding(bytes,partial)
  const s = new TextDecoder(enc).decode(bytes,{stream:partial})
  function parse(sep) {
    let count=0
    const rows=[]
    const p=new Parser(sep,r=>{ if(count++ >= (o.head||0) && rows.length<101 && !(o.skipEmpty && r.every(v=>!(o.trim?v.trim():v)))) rows.push(r) })
    p.push(s)
    if(!partial) p.finish()
    return {rows,count}
  }
  let best=-1, result, separator
  for (const sep of o.separator ? [o.separator] : separators) {
    let parsed
    try { parsed=parse(sep) } catch { continue }
    const freq=new Map()
    for(const r of parsed.rows) if(r.length>1) freq.set(r.length,(freq.get(r.length)||0)+1)
    const score=Math.max(0,...freq.values())/Math.max(1,parsed.rows.length)
    if(score>best) { best=score; result=parsed; separator=sep }
  }
  if(!result) throw Error('quotes')
  let rows=result.rows
  if(partial && rows.length<101) {
    // The first megabyte can end inside a record or before the requested header.
    rows=[]
    let seen=0
    const parser=new Parser(separator,r=>{
      if(seen++ >= (o.head||0) && rows.length<101 && !(o.skipEmpty && r.every(v=>!(o.trim?v.trim():v)))) rows.push(r)
    })
    const reader=file.stream().pipeThrough(new TextDecoderStream(enc)).getReader()
    try {
      while(rows.length<101) {
        const {done,value}=await reader.read()
        if(done) {parser.finish();break}
        parser.push(value)
      }
    } finally {await reader.cancel();reader.releaseLock()}
  }
  const width=Math.max(0,...rows.map(r=>r.length))
  const data=rows.slice(o.header===false?0:1, o.header===false?100:101)
  return {encoding:enc,separator,estimate:Math.ceil(file.size*Math.max(1,result.count)/Math.max(1,bytes.length)),rows:data,names:Array.from({length:width},(_,i)=>o.header!==false && rows[0]?.[i] || '#'+(i+1)),columns:Array.from({length:width},(_,i)=>column(data.map(r=>r[i]??'')))}
}
