// States after a closing quote and CR survive chunk boundaries.
export class Parser {
  constructor(separator, emit) {
    Object.assign(this, {separator, emit, row: [], field: '', quoted: false, after: false, cr: false, first: true, pending: false})
    this.special = new RegExp('[' + separator + '"\\r\\n]', 'g')
  }
  push(s) {
    let i = 0, delimiter = -2
    if (s.length && this.first) { this.first = false; i = Number(s.startsWith('\ufeff')) }
    while (i < s.length) {
      if (this.cr) { this.cr = false; if (s[i] === '\n') { i++; continue } }
      this.pending = true
      if (this.after) {
        this.after = false
        if (s[i] === '"') { this.field += '"'; this.quoted = true; i++; continue }
      }
      let end
      if (this.quoted) end = s.indexOf('"', i)
      else {
        // Most fields end at the next delimiter. Bound the lookahead on text-heavy rows.
        if (delimiter !== -1 && delimiter < i) delimiter = s.indexOf(this.separator, i)
        if (delimiter >= i && delimiter - i < 128 && !/["\r\n]/.test(s.slice(i, delimiter))) end = delimiter
        else {
          this.special.lastIndex = i
          end = this.special.exec(s)?.index ?? -1
        }
      }
      if (end < 0) { this.field += s.slice(i); break }
      this.field += s.slice(i, end)
      const c = s[end]
      i = end + 1
      if (c === '"') {
        if (this.quoted) { this.quoted = false; this.after = true }
        else if (!this.field) this.quoted = true
        else this.field += c
      } else {
        this.row.push(this.field)
        this.field = ''
        if (c !== this.separator) {
          this.emit(this.row)
          this.row = []
          this.pending = false
          this.cr = c === '\r'
        }
      }
    }
  }
  finish() {
    if (this.quoted) throw Error('quotes')
    if (this.pending) this.emit([...this.row, this.field])
  }
}
export function csv(row, sep) {
  return row.map(v => v.includes(sep) || /["\r\n]/.test(v) ? '"' + v.replaceAll('"','""') + '"' : v).join(sep)
}
