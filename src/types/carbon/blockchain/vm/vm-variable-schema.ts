import { CarbonBlobLike } from '../../../../interfaces/carbon/carbon-blob-like.js';
import { CarbonBinaryReader, CarbonBinaryWriter } from '../../../carbon-serialization.js';
import { VmType } from './vm-type.js';
import { VmStructSchema } from './vm-struct-schema.js';

/** The schema of one value: its VM type and, for a Struct or Array_Struct, the schema of the struct. */
export class VmVariableSchema implements CarbonBlobLike {
  type!: VmType;
  structure!: VmStructSchema;

  constructor(type?: VmType, structure?: VmStructSchema) {
    // VmType.Dynamic is 0, so a test for a truthy type would drop it.
    if (type !== undefined) this.type = type;
    if (structure) this.structure = structure;
  }

  write(w: CarbonBinaryWriter): void {
    w.write1(this.type & 0xff);
    if (this.type === VmType.Struct || this.type === (VmType.Struct | VmType.Array)) {
      this.structure.write(w);
    }
  }
  read(r: CarbonBinaryReader): void {
    this.type = r.read1() as VmType;
    if (this.type === VmType.Struct || this.type === (VmType.Struct | VmType.Array)) {
      this.structure = r.readBlob(VmStructSchema);
      // The struct schema of a Struct or Array_Struct type must have at least one field, as the chain
      // requires. A struct read by a struct schema without fields and without DynamicExtras takes no input
      // bytes. An Array_Struct of such structs could then ask for memory for many structs, and its input
      // would hold only their count. A struct schema with DynamicExtras and no fields is refused too.
      if (this.structure.fields.length === 0) {
        throw new Error(`${VmType[this.type]} needs at least one field in its struct schema`);
      }
    }
  }

  static read(r: CarbonBinaryReader): VmVariableSchema {
    const v = new VmVariableSchema();
    v.read(r);
    return v;
  }
}
