import { CarbonBinaryReader, CarbonBinaryWriter } from '../../src/types/carbon-serialization';
import {
  MetadataField,
  pushMetadataField,
} from '../../src/types/carbon/blockchain/modules/builders/metadata-helper';
import { NftRomBuilder } from '../../src/types/carbon/blockchain/modules/builders/nft-rom-builder';
import { TokenSchemasBuilder } from '../../src/types/carbon/blockchain/modules/builders/token-schemas-builder';
import { TokenSeriesMetadataBuilder } from '../../src/types/carbon/blockchain/modules/builders/token-series-metadata-builder';
import { TokenSchemas } from '../../src/types/carbon/blockchain/modules/token-schemas';
import {
  VmDynamicStruct,
  VmDynamicVariable,
  VmNamedDynamicVariable,
  VmNamedVariableSchema,
  VmStructArray,
  VmStructSchema,
  VmType,
  VmVariableSchema,
} from '../../src/types/carbon/blockchain/vm';
import { SmallString } from '../../src/types/carbon/small-string';
import { bytesToHex } from '../../src/utils/hex';

// The chain's layout of the values below: a string is its UTF-8 bytes and a zero byte, an Int32 four
// and an Int64 eight little-endian bytes, and a count four little-endian bytes.
const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
};
const sz = (s: string) => concat(new TextEncoder().encode(s), new Uint8Array([0]));
const u32 = (v: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v, true);
  return b;
};
const i32 = (v: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setInt32(0, v, true);
  return b;
};
const i64 = (v: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigInt64(0, v, true);
  return b;
};

// The fields every NFT token schema needs, so that TokenSchemasBuilder.fromJson accepts the schemas.
const STANDARD_ROM_FIELDS = [
  { name: 'name', type: 'String' },
  { name: 'description', type: 'String' },
  { name: 'imageURL', type: 'String' },
  { name: 'infoURL', type: 'String' },
  { name: 'royalties', type: 'Int32' },
];

// Tests of writing a struct by its schema. A missing field and a field with a value of another type are
// written as the default value of the schema type. In both cases the write must return false, as the
// chain's writer does. For a complete struct it must return true. In an Array_Struct value every struct
// must be written, even after one that fails. So the bytes hold as many structs as the count says.
describe('writing a struct by its schema', () => {
  const schema = new VmStructSchema([
    new VmNamedVariableSchema('class', VmType.String),
    new VmNamedVariableSchema('level', VmType.Int32),
  ]);
  const structOf = (...fields: VmNamedDynamicVariable[]) => {
    const struct = new VmDynamicStruct();
    struct.fields = fields;
    return struct;
  };
  const write = (...fields: VmNamedDynamicVariable[]) => {
    const w = new CarbonBinaryWriter();
    const written = structOf(...fields).writeWithSchema(schema, w);
    return { written, hex: bytesToHex(w.toUint8Array()) };
  };
  const mage = VmNamedDynamicVariable.from('class', VmType.String, 'mage');
  const level3 = VmNamedDynamicVariable.from('level', VmType.Int32, 3);

  it('writes the default for a missing field and reports the struct as not written', () => {
    expect(write(level3)).toEqual({ written: false, hex: bytesToHex(concat(sz(''), i32(3))) });
  });

  it('writes the default for a value of another type and reports the struct as not written', () => {
    const levelAsText = VmNamedDynamicVariable.from('level', VmType.String, '3');
    expect(write(mage, levelAsText)).toEqual({
      written: false,
      hex: bytesToHex(concat(sz('mage'), i32(0))),
    });
  });

  it('reports a complete struct as written', () => {
    expect(write(mage, level3)).toEqual({
      written: true,
      hex: bytesToHex(concat(sz('mage'), i32(3))),
    });
  });

  it('writes every struct of an Array_Struct value after one fails', () => {
    const array = new VmStructArray();
    array.schema = schema;
    array.structs = [structOf(level3), structOf(mage, level3)];
    const value = new VmDynamicVariable();
    value.type = VmType.Array_Struct;
    value.data = array;
    const w = new CarbonBinaryWriter();

    expect(value.writeWithSchema(new VmVariableSchema(VmType.Array_Struct, schema), w)).toBe(false);
    expect(bytesToHex(w.toUint8Array())).toBe(
      bytesToHex(concat(u32(2), sz(''), i32(3), sz('mage'), i32(3)))
    );
  });
});

// The NFT ROM builder and the series metadata builder set `_i`, `rom` and `mode` themselves, with the
// types that the chain gives these fields. The tests declare one of these fields with another type in a
// hand-built schema. Each builder must refuse the data with "Metadata does not match the schema".
describe('a metadata builder whose schema cannot hold the data', () => {
  it('refuses NFT ROM data when the schema gives rom the type String', () => {
    const romAsText = new VmStructSchema([
      new VmNamedVariableSchema('_i', VmType.Int256),
      new VmNamedVariableSchema('rom', VmType.String),
    ]);
    expect(() => NftRomBuilder.buildAndSerialize(romAsText, 1n, [])).toThrow(
      'Metadata does not match the schema'
    );
  });

  it('refuses series metadata when the schema gives mode the type Int32', () => {
    const modeAsInt32 = new VmStructSchema([
      new VmNamedVariableSchema('_i', VmType.Int256),
      new VmNamedVariableSchema('mode', VmType.Int32),
      new VmNamedVariableSchema('rom', VmType.Bytes),
    ]);
    expect(() => TokenSeriesMetadataBuilder.buildAndSerialize(modeAsInt32, 1n, [])).toThrow(
      'Metadata does not match the schema'
    );
  });
});

// A Dynamic field holds a value of any VM type. VmType.Dynamic is 0, so a schema field of that type
// has to keep the 0 instead of being taken for a field without a type.
describe('a schema field of type Dynamic', () => {
  it('writes its name and the type byte 0, and reads back as Dynamic', () => {
    const w = new CarbonBinaryWriter();
    new VmNamedVariableSchema('anything', VmType.Dynamic).write(w);

    // A small string is its length byte and its UTF-8 bytes. The type follows as one byte.
    const name = bytesToHex(new TextEncoder().encode('anything'));
    expect(bytesToHex(w.toUint8Array())).toBe(`08${name}00`);
    const read = VmNamedVariableSchema.read(new CarbonBinaryReader(w.toUint8Array()));
    expect(read.name.data).toBe('anything');
    expect(read.schema.type).toBe(VmType.Dynamic);
  });

  it('keeps its type when a variable schema is made from it', () => {
    expect(new VmVariableSchema(VmType.Dynamic).type).toBe(VmType.Dynamic);
  });

  it('is serialized with the token schemas that TokenSchemasBuilder.fromJson reads', () => {
    const schemas = TokenSchemasBuilder.fromJson(
      JSON.stringify({
        seriesMetadata: [],
        rom: [...STANDARD_ROM_FIELDS, { name: 'anything', type: 'Dynamic' }],
        ram: [],
      })
    );

    const read = TokenSchemas.read(new CarbonBinaryReader(TokenSchemasBuilder.serialize(schemas)));
    const field = read.rom.fields.find((f) => f.name.data === 'anything');
    expect(field?.schema.type).toBe(VmType.Dynamic);
  });
});

// NFT data and series metadata are written by their schema: only the values, in schema order. A Struct
// or Array_Struct field inside is written by that field's own struct schema, so it has to be read by
// it as well.
describe('a struct written by its schema', () => {
  const statsSchema = new VmStructSchema([
    new VmNamedVariableSchema('hp', VmType.Int32),
    new VmNamedVariableSchema('tag', VmType.String),
  ]);
  const itemSchema = new VmStructSchema([new VmNamedVariableSchema('id', VmType.Int64)]);
  const fields = [
    new VmNamedVariableSchema('stats', new VmVariableSchema(VmType.Struct, statsSchema)),
    new VmNamedVariableSchema('items', new VmVariableSchema(VmType.Array_Struct, itemSchema)),
    new VmNamedVariableSchema('note', VmType.String),
  ];
  const schema = new VmStructSchema(fields);
  const metadata: MetadataField[] = [
    { name: 'stats', value: { hp: 7, tag: 'x' } },
    { name: 'items', value: [{ id: 1n }, { id: 2n }] },
    { name: 'note', value: 'after the structs' },
  ];

  it('reads its Struct and Array_Struct fields back by their own schemas', () => {
    const struct = new VmDynamicStruct();
    for (const f of fields) pushMetadataField(f, struct, metadata);
    const w = new CarbonBinaryWriter();
    expect(struct.writeWithSchema(schema, w)).toBe(true);
    expect(bytesToHex(w.toUint8Array())).toBe(
      bytesToHex(concat(i32(7), sz('x'), u32(2), i64(1n), i64(2n), sz('after the structs')))
    );

    const read = new VmDynamicStruct();
    read.readWithSchema(schema, new CarbonBinaryReader(w.toUint8Array()));

    const stats = read.getValue(new SmallString('stats'))?.data as VmDynamicStruct;
    expect(stats.getValue(new SmallString('hp'))?.data).toBe(7);
    expect(stats.getValue(new SmallString('tag'))?.data).toBe('x');
    const items = read.getValue(new SmallString('items'))?.data as VmStructArray;
    expect(items.structs.map((s) => s.getValue(new SmallString('id'))?.data)).toEqual([1n, 2n]);
    expect(read.getValue(new SmallString('note'))?.data).toBe('after the structs');
  });
});

// The count of an Array_Struct value comes from the input. The chain refuses a count larger than the
// number of bytes left, also when the struct schema has no fields and the structs take no bytes. The
// reader must refuse such a count too, before it creates that many structs.
describe('the count of an Array_Struct value', () => {
  const emptyStructs = new VmVariableSchema(VmType.Array_Struct, new VmStructSchema([]));

  it('is refused when it is larger than the number of bytes left', () => {
    const read = new VmDynamicVariable();
    expect(() => read.readWithSchema(emptyStructs, new CarbonBinaryReader(u32(1000)))).toThrow(
      'array length 1000 exceeds remaining bytes 0'
    );
  });

  // The two bytes after the count belong to the next value, so they must stay unread.
  it('is read when it is not larger than the number of bytes left', () => {
    const next = new Uint8Array([0xaa, 0xbb]);
    const r = new CarbonBinaryReader(concat(u32(2), next));
    const read = new VmDynamicVariable();
    read.readWithSchema(emptyStructs, r);
    expect((read.data as VmStructArray).structs).toHaveLength(2);
    expect(bytesToHex(r.readRemaining())).toBe(bytesToHex(next));
  });
});

// A struct schema that is read must not hold a Struct or Array_Struct field whose struct schema has no
// fields, at any depth and also with DynamicExtras, as the chain requires. A field whose struct schema has
// fields reads, and so does a struct schema without fields that is not a field.
describe('a struct field without fields in a struct schema that is read', () => {
  const noFields = new VmStructSchema([]);
  const extrasOnly = new VmStructSchema([], VmStructSchema.Flags.DynamicExtras);
  const withId = new VmStructSchema([new VmNamedVariableSchema('id', VmType.Int64)]);
  const holding = (type: VmType, structure: VmStructSchema) =>
    new VmStructSchema([new VmNamedVariableSchema('s', new VmVariableSchema(type, structure))]);
  // Writes `schema` and reads it back.
  const read = (schema: VmStructSchema): VmStructSchema => {
    const w = new CarbonBinaryWriter();
    schema.write(w);
    return VmStructSchema.read(new CarbonBinaryReader(w.toUint8Array()));
  };

  it.each([
    ['a Struct field without fields', holding(VmType.Struct, noFields), 'Struct'],
    [
      'an Array_Struct field without fields',
      holding(VmType.Array_Struct, noFields),
      'Array_Struct',
    ],
    ['a Struct field with only extra fields', holding(VmType.Struct, extrasOnly), 'Struct'],
    [
      'an Array_Struct field with only extra fields',
      holding(VmType.Array_Struct, extrasOnly),
      'Array_Struct',
    ],
    [
      'an Array_Struct field without fields inside a Struct field',
      holding(VmType.Struct, holding(VmType.Array_Struct, noFields)),
      'Array_Struct',
    ],
  ])('refuses %s', (_name, schema, type) => {
    // An Error passed to toThrow checks the whole message, so "Struct" does not match "Array_Struct".
    expect(() => read(schema)).toThrow(
      new Error(`${type} needs at least one field in its struct schema`)
    );
  });

  it.each([
    ['a Struct field with fields', holding(VmType.Struct, withId)],
    ['an Array_Struct field with fields', holding(VmType.Array_Struct, withId)],
    ['a struct schema without fields', noFields],
    ['a struct schema with only extra fields', extrasOnly],
  ])('reads %s', (_name, schema) => {
    expect(read(schema).fields).toHaveLength(schema.fields.length);
  });
});

// A Dynamic field is written as its value's type byte and then the value. An Array_Dynamic field is a
// count and then each item in the same way.
describe('a struct with Dynamic fields written by its schema', () => {
  const fields = [
    new VmNamedVariableSchema('extra', VmType.Dynamic),
    new VmNamedVariableSchema('extras', new VmVariableSchema(VmType.Array_Dynamic)),
    new VmNamedVariableSchema('note', VmType.String),
  ];
  const schema = new VmStructSchema(fields);
  const metadata: MetadataField[] = [
    { name: 'extra', value: { type: 'Int64', value: '9007199254740993' } },
    {
      name: 'extras',
      value: [
        { type: 'String', value: 'a' },
        { type: 'Int32', value: 7 },
      ],
    },
    { name: 'note', value: 'after the dynamic values' },
  ];

  it('writes each value with its type, as the chain reads it, and reads it back', () => {
    const struct = new VmDynamicStruct();
    for (const f of fields) pushMetadataField(f, struct, metadata);
    const w = new CarbonBinaryWriter();
    expect(struct.writeWithSchema(schema, w)).toBe(true);
    expect(bytesToHex(w.toUint8Array())).toBe(
      bytesToHex(
        concat(
          new Uint8Array([VmType.Int64]),
          i64(9007199254740993n),
          u32(2),
          new Uint8Array([VmType.String]),
          sz('a'),
          new Uint8Array([VmType.Int32]),
          i32(7),
          sz('after the dynamic values')
        )
      )
    );

    const read = new VmDynamicStruct();
    read.readWithSchema(schema, new CarbonBinaryReader(w.toUint8Array()));

    const extra = read.getValue(new SmallString('extra'))?.data as VmDynamicVariable;
    expect([extra.type, extra.data]).toEqual([VmType.Int64, 9007199254740993n]);
    const extras = read.getValue(new SmallString('extras'))?.data as VmDynamicVariable[];
    expect(extras.map((item) => [item.type, item.data])).toEqual([
      [VmType.String, 'a'],
      [VmType.Int32, 7],
    ]);
    expect(read.getValue(new SmallString('note'))?.data).toBe('after the dynamic values');
  });
});
