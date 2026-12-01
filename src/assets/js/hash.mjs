export class HashTable {
  constructor(capacity=16) {
    this.keys=new Uint32Array(capacity*2)
    this.size=0
  }
  slot(a,b) {
    const mask=this.keys.length/2-1
    let i=(a & mask)*2
    while(this.keys[i] || this.keys[i+1]) {
      if(this.keys[i]===a && this.keys[i+1]===b) break
      i=(((i/2)+1)&mask)*2
    }
    return i
  }
  add(a,b) {
    if(!a && !b) { if(this.zero) return false; this.zero=true; return true }
    let i=this.slot(a,b)
    if(this.keys[i] || this.keys[i+1]) return false
    if(this.size+1>this.keys.length*.35) {
      const old=this.keys
      this.keys=new Uint32Array(old.length*2)
      for(let j=0;j<old.length;j+=2) if(old[j]||old[j+1]) {
        const k=this.slot(old[j],old[j+1])
        this.keys[k]=old[j]; this.keys[k+1]=old[j+1]
      }
      i=this.slot(a,b)
    }
    this.keys[i]=a; this.keys[i+1]=b; this.size++
    return true
  }
  unique(s) {
    let a=2166136261,b=5381
    for(let i=0;i<s.length;i++) {
      const c=s.charCodeAt(i)
      a=Math.imul(a^c,16777619)
      b=Math.imul(b^c,0x5bd1e995); b^=b>>>15
    }
    return this.add((a^(a>>>16))>>>0,b>>>0)
  }
}
