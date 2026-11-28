import { bytesToHex, hexToBytes } from '../../src/core/utils';
import { CarbonBinaryReader, CarbonBinaryWriter } from '../../src/types/carbon-serialization';
import { SmallString } from '../../src/types/carbon/small-string';
import {
  VmDynamicStruct,
  VmNamedDynamicVariable,
  VmType,
} from '../../src/types/carbon/blockchain/vm';

// The chain requires the fields of a dynamic struct in the byte order of their UTF-8 names, as strcmp
// gives it. It refuses token metadata in another order. JavaScript compares strings by UTF-16 code
// units. The two orders differ for a name with a character above U+FFFF and a name with a character
// from U+E000 to U+FFFF. U+E000 is EE 80 80 in UTF-8, and U+1F600 is F0 9F 98 80. So in byte order
// U+E000 comes first. In UTF-16 order U+1F600 comes first, because its first code unit is the
// surrogate D83D.

const privateUse = String.fromCodePoint(0xe000);
const emoji = String.fromCodePoint(0x1f600);

// The bytes of the struct { U+E000: "a", U+1F600: "b" } in byte order: the field count, then for each
// field the name with its length byte and the value with its type byte (0x16, String) and a closing
// zero byte.
const structInByteOrder = '0200000003EE808016610004F09F9880166200';

const write = (struct: VmDynamicStruct): string => {
  const w = new CarbonBinaryWriter();
  struct.write(w);
  return bytesToHex(w.toUint8Array()).toUpperCase();
};

describe('VmDynamicStruct name order', () => {
  it('SmallString.compareTo compares the UTF-8 bytes', () => {
    expect(new SmallString(privateUse).compareTo(new SmallString(emoji))).toBeLessThan(0);
    expect(new SmallString(emoji).compareTo(new SmallString(privateUse))).toBeGreaterThan(0);
    expect(new SmallString('name').compareTo(new SmallString('names'))).toBeLessThan(0);
    expect(new SmallString('name').compareTo(new SmallString('name'))).toBe(0);
  });

  it('writes the fields in the byte order of their names', () => {
    const struct = new VmDynamicStruct();
    struct.fields = [
      VmNamedDynamicVariable.from(emoji, VmType.String, 'b'),
      VmNamedDynamicVariable.from(privateUse, VmType.String, 'a'),
    ];

    expect(write(struct)).toBe(structInByteOrder);
  });

  // An update reads stored metadata and writes it again. The written struct must keep the byte order of
  // the chain.
  it('keeps the byte order when a struct is read and written again', () => {
    const struct = VmDynamicStruct.read(new CarbonBinaryReader(hexToBytes(structInByteOrder)));

    expect(write(struct)).toBe(structInByteOrder);
  });
});
