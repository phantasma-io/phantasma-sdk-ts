import { CarbonBlobLike } from '../../interfaces/carbon/carbon-blob-like.js';
import { CarbonBinaryReader, CarbonBinaryWriter } from '../carbon-serialization.js';

export class SmallString implements CarbonBlobLike {
  constructor(public data: string = '') {
    const len = new TextEncoder().encode(data).length;
    if (len > 255) throw new Error('SmallString too long');
  }
  write(w: CarbonBinaryWriter): void {
    const bytes = new TextEncoder().encode(this.data);
    if (bytes.length > 255) throw new Error('SmallString too long');
    w.write1(bytes.length);
    for (let i = 0; i < bytes.length; i++) w.write1(bytes[i]);
  }
  read(r: CarbonBinaryReader) {
    const len = r.read1();
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = r.read1();
    this.data = new TextDecoder().decode(out);
  }
  static read(r: CarbonBinaryReader): SmallString {
    const v = new SmallString();
    v.read(r);
    return v;
  }
  static readonly empty = new SmallString('');

  /**
   * Compares the UTF-8 bytes of this string with those of `other`. Returns a negative number if this
   * string comes first, zero if the bytes are equal, and a positive number if this string comes second.
   * The chain requires the field names of a dynamic struct in this byte order, as strcmp gives it. It
   * refuses metadata in another order. JavaScript compares strings by UTF-16 code units. That order
   * differs for a name with a character above U+FFFF and a name with a character from U+E000 to U+FFFF.
   */
  compareTo(other: SmallString): number {
    if (this.data === other.data) return 0;
    const mine = new TextEncoder().encode(this.data);
    const theirs = new TextEncoder().encode(other.data);
    const common = Math.min(mine.length, theirs.length);
    for (let i = 0; i < common; i++) {
      if (mine[i] !== theirs[i]) return mine[i] < theirs[i] ? -1 : 1;
    }
    return mine.length - theirs.length;
  }
}
