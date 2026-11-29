import { CarbonBinaryWriter } from '../../../../carbon-serialization.js';
import { VmDynamicStruct, VmNamedDynamicVariable, VmStructSchema, VmType } from '../../vm/index.js';
import { StandardMeta } from '../standard-meta.js';
import {
  findMetadataField,
  MetadataField,
  pushMetadataField,
  seriesDefaultMetadataFields,
} from './metadata-helper.js';

export class TokenSeriesMetadataBuilder {
  static buildAndSerialize(
    seriesMetadataSchema: VmStructSchema,
    newPhantasmaSeriesId: bigint,
    metadata: MetadataField[]
  ): Uint8Array {
    const wMetadata = new CarbonBinaryWriter();

    const sharedRomField = findMetadataField(metadata, 'rom');
    let rom: Uint8Array | string = new Uint8Array();
    if (sharedRomField) {
      if (
        !(sharedRomField.value instanceof Uint8Array || typeof sharedRomField.value === 'string')
      ) {
        throw Error("'rom' must be a byte array or hex string");
      }
      rom = sharedRomField.value;
    }

    const seriesMetadata = new VmDynamicStruct();
    seriesMetadata.fields = [
      VmNamedDynamicVariable.from(StandardMeta.id, VmType.Int256, newPhantasmaSeriesId),
      VmNamedDynamicVariable.from('mode', VmType.Int8, rom == null || rom.length == 0 ? 0 : 1),
      VmNamedDynamicVariable.from('rom', VmType.Bytes, rom),
    ];

    seriesMetadataSchema.fields.forEach((s) => {
      // We don't verify default fields here, they are treated differently
      // in the code above.
      if (!seriesDefaultMetadataFields.some((df) => df.name === s.name.data)) {
        pushMetadataField(s, seriesMetadata, metadata);
      }
    });

    // The fields above are converted by their schemas. `_i`, `mode` and `rom` are set with the types
    // that the chain gives them. So the write fails only if a hand-built schema declares one of these
    // three with another type. A failed write would put a default value in place of a real value, so the
    // data is refused.
    if (!seriesMetadata.writeWithSchema(seriesMetadataSchema, wMetadata)) {
      throw new Error('Metadata does not match the schema');
    }

    return wMetadata.toUint8Array();
  }
}
