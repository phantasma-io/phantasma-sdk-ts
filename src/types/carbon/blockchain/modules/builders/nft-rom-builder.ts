import { CarbonBinaryWriter } from '../../../../carbon-serialization.js';
import { VmDynamicStruct, VmNamedDynamicVariable, VmStructSchema, VmType } from '../../vm/index.js';
import { StandardMeta } from '../standard-meta.js';
import {
  findMetadataField,
  MetadataField,
  nftDefaultMetadataFields,
  pushMetadataField,
} from './metadata-helper.js';

export class NftRomBuilder {
  static buildAndSerialize(
    nftRomSchema: VmStructSchema,
    phantasmaNftId: bigint,
    metadata: MetadataField[]
  ): Uint8Array {
    const wRom = new CarbonBinaryWriter();

    const romField = findMetadataField(metadata, 'rom');
    let rom: Uint8Array | string = new Uint8Array();
    if (romField) {
      if (!(romField.value instanceof Uint8Array || typeof romField.value === 'string')) {
        throw Error("'rom' must be a byte array or hex string");
      }
      rom = romField.value;
    }

    const nftRom = new VmDynamicStruct();
    nftRom.fields = [
      VmNamedDynamicVariable.from(StandardMeta.id, VmType.Int256, phantasmaNftId),
      VmNamedDynamicVariable.from('rom', VmType.Bytes, rom),
    ];

    nftRomSchema.fields.forEach((s) => {
      // We don't verify default fields here, they are treated differently
      // in the code above.
      if (!nftDefaultMetadataFields.some((df) => df.name === s.name.data)) {
        pushMetadataField(s, nftRom, metadata);
      }
    });

    // The fields above are converted by their schemas. `_i` and `rom` are set with the types that the
    // chain gives them. So the write fails only if a hand-built schema declares `_i` or `rom` with
    // another type. A failed write would put a default value in place of a real value, so the data is
    // refused.
    if (!nftRom.writeWithSchema(nftRomSchema, wRom)) {
      throw new Error('Metadata does not match the schema');
    }

    // console.log("nftRom.fields.length: ", nftRom.fields.length);
    // TokenSchemasBuilder.logSchema(nftRomSchema);

    return wRom.toUint8Array();
  }
}
