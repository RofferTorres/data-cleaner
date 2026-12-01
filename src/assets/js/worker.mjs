import {sample,MAX_FILE_BYTES,FALLBACK} from './sample.mjs'
import {clean} from './engine.mjs'
self.onmessage=async({data:{kind,file,o,name}})=>{
  let handle
  try {
    if(file.size>MAX_FILE_BYTES) throw Error('tooLarge')
    if(kind==='sample') {postMessage({kind,info:await sample(file,o)});return}
    const storage=navigator.storage
    const estimate=await storage?.estimate?.()
    if(estimate && estimate.quota-estimate.usage<file.size*1.1) throw Error('space')
    let entry
    try {
      const root=await storage.getDirectory()
      entry=await root.getFileHandle(name,{create:true})
      handle=await entry.createSyncAccessHandle()
    } catch(e) {if(!['TypeError','NotSupportedError','SecurityError','InvalidStateError','NotAllowedError'].includes(e.name)) throw e}
    if(!handle && file.size>FALLBACK) throw Error('fallback')
    const chunks=[]
    let last=-Infinity,previous,start=performance.now(),size=0
    const report=await clean(file,o,chunk=>{
      if(handle) {
        let offset=0
        while(offset<chunk.length) {
          const n=handle.write(chunk.subarray(offset),{at:size+offset})
          if(!n) throw Error('write')
          offset+=n
        }
      } else chunks.push(new Blob([chunk]))
      size+=chunk.length
    },(phase,bytes,rows)=>{
      const now=performance.now()
      if(previous!==phase) {previous=phase;start=now}
      if(now-last<250) return
      last=now
      postMessage({kind:'progress',phase,rows,percent:Math.floor(100*bytes/file.size),eta:now-start>=2000 && bytes?Math.ceil((now-start)/1000*(file.size/bytes-1)):null})
    })
    const stored=Boolean(handle)
    handle?.flush()
    handle?.close();handle=null
    postMessage({kind:'done',report,size,blob:stored?undefined:new Blob(chunks)})
  } catch(e) {
    postMessage({kind:'error',error:e instanceof RangeError?'allocation':e.name==='QuotaExceededError'?'space':e.message})
  } finally {handle?.close()}
}
