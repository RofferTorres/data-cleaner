// States after a closing quote and CR survive chunk boundaries.
export class Parser {
  constructor(separator, emit) {
    Object.assign(this, {
      separator,
      emit,
      row: [],
      field: '',
      quoted: false,
      after: false,
      cr: false,
      first: true,
      pending: false,
    });
    this.special = new RegExp('[' + separator + '"\\r\\n]', 'g');
  }
  push(chunk) {
    let i = 0,
      delimiter = -2;
    if (chunk.length && this.first) {
      this.first = false;
      i = Number(chunk.startsWith('\ufeff'));
    }
    while (i < chunk.length) {
      if (this.cr) {
        this.cr = false;
        if (chunk[i] === '\n') {
          i++;
          continue;
        }
      }
      this.pending = true;
      if (this.after) {
        this.after = false;
        if (chunk[i] === '"') {
          this.field += '"';
          this.quoted = true;
          i++;
          continue;
        }
      }
      let end;
      if (this.quoted) end = chunk.indexOf('"', i);
      else {
        // Most fields end at the next delimiter. Bound the lookahead on text-heavy rows.
        if (delimiter !== -1 && delimiter < i)
          delimiter = chunk.indexOf(this.separator, i);
        if (
          delimiter >= i &&
          delimiter - i < 128 &&
          !/["\r\n]/.test(chunk.slice(i, delimiter))
        )
          end = delimiter;
        else {
          this.special.lastIndex = i;
          end = this.special.exec(chunk)?.index ?? -1;
        }
      }
      if (end < 0) {
        this.field += chunk.slice(i);
        break;
      }
      this.field += chunk.slice(i, end);
      const character = chunk[end];
      i = end + 1;
      if (character === '"') {
        if (this.quoted) {
          this.quoted = false;
          this.after = true;
        } else if (!this.field) this.quoted = true;
        else this.field += character;
      } else {
        this.row.push(this.field);
        this.field = '';
        if (character !== this.separator) {
          this.emit(this.row);
          this.row = [];
          this.pending = false;
          this.cr = character === '\r';
        }
      }
    }
  }
  finish() {
    if (this.quoted) throw Error('quotes');
    if (this.pending) this.emit([...this.row, this.field]);
  }
}
export function csv(row, separator) {
  return row
    .map((value) =>
      value.includes(separator) || /["\r\n]/.test(value)
        ? '"' + value.replaceAll('"', '""') + '"'
        : value,
    )
    .join(separator);
}
