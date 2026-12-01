export class HashTable {
  constructor(capacity = 16) {
    this.keys = new Uint32Array(capacity * 2);
    this.size = 0;
  }
  slot(firstHash, secondHash) {
    // Each probe advances one pair of words and wraps at the end of the table.
    const mask = this.keys.length / 2 - 1;
    let i = (firstHash & mask) * 2;
    while (this.keys[i] || this.keys[i + 1]) {
      if (this.keys[i] === firstHash && this.keys[i + 1] === secondHash) break;
      i = ((i / 2 + 1) & mask) * 2;
    }
    return i;
  }
  add(firstHash, secondHash) {
    if (!firstHash && !secondHash) {
      if (this.zero) return false;
      this.zero = true;
      return true;
    }
    let i = this.slot(firstHash, secondHash);
    if (this.keys[i] || this.keys[i + 1]) return false;
    if (this.size + 1 > this.keys.length * 0.35) {
      const old = this.keys;
      this.keys = new Uint32Array(old.length * 2);
      for (let j = 0; j < old.length; j += 2)
        if (old[j] || old[j + 1]) {
          const newSlot = this.slot(old[j], old[j + 1]);
          this.keys[newSlot] = old[j];
          this.keys[newSlot + 1] = old[j + 1];
        }
      i = this.slot(firstHash, secondHash);
    }
    this.keys[i] = firstHash;
    this.keys[i + 1] = secondHash;
    this.size++;
    return true;
  }
  unique(line) {
    let firstHash = 2166136261,
      secondHash = 5381;
    for (let i = 0; i < line.length; i++) {
      const codeUnit = line.charCodeAt(i);
      firstHash = Math.imul(firstHash ^ codeUnit, 16777619);
      secondHash = Math.imul(secondHash ^ codeUnit, 0x5bd1e995);
      secondHash ^= secondHash >>> 15;
    }
    return this.add((firstHash ^ (firstHash >>> 16)) >>> 0, secondHash >>> 0);
  }
}
