/**
 * Utility for parsing and compiling Red Alert 2 CSF (string table) files.
 * Supports binary .csf format, encryption/decryption, and standard language sets.
 */

export interface CsfLabel {
  id: string; // Unique UI identifier
  name: string; // The label key, e.g. "TXT:PLAY"
  value: string; // The translated string value
  extraValue?: string; // Optional extra string (e.g., in Yuri's Revenge)
  hasExtraValue?: boolean; // Preserve an empty WRTS record (distinct from RTS)
  hasString?: boolean; // False preserves an empty LBL record without a string pair
}

export interface CsfFile {
  version: number;
  language: number;
  reserved?: number; // Preserve opaque header value on round-trip
  labels: CsfLabel[];
}

export const LANGUAGES: { [key: number]: string } = {
  0: "US (English)",
  1: "UK (English)",
  2: "German",
  3: "French",
  4: "Spanish",
  5: "Italian",
  6: "Japanese",
  7: "Jabberwockie",
  8: "Korean",
  9: "Chinese"
};

export const LANGUAGE_LIST = Object.entries(LANGUAGES).map(([key, val]) => ({
  id: parseInt(key),
  name: val
}));

// Decode UTF-16 Little Endian bytes to Javascript string
function decodeUTF16LE(bytes: Uint8Array): string {
  const chars: string[] = [];
  for (let i = 0; i < bytes.length; i += 2) {
    if (i + 1 < bytes.length) {
      const code = bytes[i] | (bytes[i + 1] << 8);
      chars.push(String.fromCharCode(code));
    }
  }
  return chars.join("");
}

// Encode Javascript string to UTF-16 Little Endian bytes
function encodeUTF16LE(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length * 2);
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    bytes[i * 2] = code & 0xFF;
    bytes[i * 2 + 1] = (code >> 8) & 0xFF;
  }
  return bytes;
}

class BufferReader {
  private view: DataView;
  private bytes: Uint8Array;
  public offset: number = 0;

  constructor(buffer: ArrayBuffer) {
    this.view = new DataView(buffer);
    this.bytes = new Uint8Array(buffer);
  }

  readUint32(): number {
    if (this.offset + 4 > this.bytes.length) {
      throw new Error("Unexpected end of file while reading Uint32");
    }
    const val = this.view.getUint32(this.offset, true); // Little-endian
    this.offset += 4;
    return val;
  }

  readBytes(length: number): Uint8Array {
    if (this.offset + length > this.bytes.length) {
      throw new Error(`Unexpected end of file while reading ${length} bytes`);
    }
    const val = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return val;
  }

  readStringASCII(length: number): string {
    const bytes = this.readBytes(length);
    let str = "";
    for (let i = 0; i < bytes.length; i++) {
      str += String.fromCharCode(bytes[i]);
    }
    return str;
  }

  get remaining(): number {
    return this.bytes.length - this.offset;
  }
}

class BufferWriter {
  private chunks: Uint8Array[] = [];
  private totalLength: number = 0;

  writeBytes(bytes: Uint8Array) {
    this.chunks.push(bytes);
    this.totalLength += bytes.length;
  }

  writeUint32(val: number) {
    assertUint32(val, "CSF integer");
    const buf = new ArrayBuffer(4);
    const view = new DataView(buf);
    view.setUint32(0, val, true); // Little endian
    this.writeBytes(new Uint8Array(buf));
  }

  writeStringASCII(str: string) {
    assertByteString(str, "CSF label or extra value");
    const bytes = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
      bytes[i] = str.charCodeAt(i);
    }
    this.writeBytes(bytes);
  }

  toUint8Array(): Uint8Array {
    const result = new Uint8Array(this.totalLength);
    let offset = 0;
    for (const chunk of this.chunks) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  }
}

function assertUint32(value: number, field: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xFFFFFFFF) {
    throw new Error(`${field} must be an unsigned 32-bit integer`);
  }
}

// Preserve raw 8-bit values from legacy files; never silently truncate Unicode.
function assertByteString(value: string, field: string): void {
  if (typeof value !== "string" || /[^\u0000-\u00FF]/u.test(value)) {
    throw new Error(`${field} must contain only 8-bit characters; use Unicode in the main value`);
  }
}

export function labelHasExtraValue(label: CsfLabel): boolean {
  return label.hasExtraValue === true || (typeof label.extraValue === "string" && label.extraValue.length > 0);
}

function assertLabel(label: CsfLabel): void {
  if (typeof label.name !== "string" || typeof label.value !== "string") {
    throw new Error("CSF labels require string names and values");
  }
  assertByteString(label.name, `Label name "${label.name}"`);
  if (label.extraValue !== undefined) assertByteString(label.extraValue, `Extra value for "${label.name}"`);
  if (label.hasString === false && (label.value !== "" || labelHasExtraValue(label))) {
    throw new Error(`Label "${label.name}" cannot contain text without a string record`);
  }
}

/**
 * Parses an ArrayBuffer containing a CSF file. Truncated, inconsistent or
 * unsupported records must fail instead of silently dropping data on export.
 */
export function parseCsf(buffer: ArrayBuffer): CsfFile {
  const reader = new BufferReader(buffer);
  const magic = reader.readStringASCII(4);
  if (magic !== " FSC") throw new Error(`Invalid CSF magic identifier. Expected " FSC", got "${magic}"`);

  const version = reader.readUint32();
  const numLabels = reader.readUint32();
  const numStrings = reader.readUint32();
  const reserved = reader.readUint32();
  const language = reader.readUint32();

  if (numLabels > Math.floor(reader.remaining / 12)) {
    throw new Error("CSF label count exceeds remaining file size");
  }

  const labels: CsfLabel[] = [];
  let stringsRead = 0;
  for (let i = 0; i < numLabels; i++) {
    const lblMagic = reader.readStringASCII(4);
    if (lblMagic !== " LBL") throw new Error(`Invalid label magic at label index ${i}: "${lblMagic}"`);
    const count = reader.readUint32();
    const nameLength = reader.readUint32();
    const name = reader.readStringASCII(nameLength);
    if (count > 1) {
      throw new Error(`Label "${name}" has ${count} string records; this editor currently supports at most one`);
    }
    const label: CsfLabel = { id: `csf_${i}`, name, value: "", extraValue: "" };
    if (count === 0) {
      label.hasString = false;
    } else {
      stringsRead++;
      const strMagic = reader.readStringASCII(4);
      if (strMagic !== " RTS" && strMagic !== "WRTS") {
        throw new Error(`Invalid string magic under "${name}": "${strMagic}"`);
      }
      const valueLength = reader.readUint32();
      const encryptedBytes = reader.readBytes(valueLength * 2);
      const decryptedBytes = new Uint8Array(encryptedBytes.length);
      for (let k = 0; k < encryptedBytes.length; k++) decryptedBytes[k] = encryptedBytes[k] ^ 0xFF;
      label.value = decodeUTF16LE(decryptedBytes);
      if (strMagic === "WRTS") {
        label.extraValue = reader.readStringASCII(reader.readUint32());
        label.hasExtraValue = true;
      }
    }
    labels.push(label);
  }

  if (stringsRead !== numStrings) throw new Error(`CSF string count mismatch: header ${numStrings}, parsed ${stringsRead}`);
  if (reader.remaining !== 0) throw new Error(`Unexpected trailing CSF data (${reader.remaining} bytes)`);
  return { version, language, reserved, labels };
}

/** Validate imported JSON without coercing malformed data or reusing colliding UI IDs. */
export function parseCsfJson(input: unknown): CsfFile {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("JSON must be a CSF object with a labels array");
  }
  const raw = input as Record<string, unknown>;
  if (!Array.isArray(raw.labels)) throw new Error("JSON must contain a labels array");
  const version = (raw.version === undefined ? 3 : raw.version) as number;
  const language = (raw.language === undefined ? 0 : raw.language) as number;
  const reserved = (raw.reserved === undefined ? 0 : raw.reserved) as number;
  assertUint32(version, "Version");
  assertUint32(language, "Language");
  assertUint32(reserved, "Reserved header");
  const labels = raw.labels.map((item: unknown, i: number): CsfLabel => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`Invalid JSON label #${i + 1}`);
    const entry = item as Record<string, unknown>;
    if (typeof entry.name !== "string" || typeof entry.value !== "string" ||
        (entry.extraValue !== undefined && typeof entry.extraValue !== "string") ||
        (entry.hasExtraValue !== undefined && typeof entry.hasExtraValue !== "boolean") ||
        (entry.hasString !== undefined && typeof entry.hasString !== "boolean")) {
      throw new Error(`Invalid JSON fields in label #${i + 1}`);
    }
    const label: CsfLabel = { id: `json_${i}`, name: entry.name, value: entry.value };
    if (entry.extraValue !== undefined) label.extraValue = entry.extraValue as string;
    if (entry.hasExtraValue !== undefined) label.hasExtraValue = entry.hasExtraValue as boolean;
    if (entry.hasString !== undefined) label.hasString = entry.hasString as boolean;
    assertLabel(label);
    return label;
  });
  return { version, language, reserved, labels };
}

/** Compile a validated CSF document; preserve reserved, zero-pair and WRTS records. */
export function compileCsf(csf: CsfFile): Uint8Array {
  assertUint32(csf.version, "Version");
  assertUint32(csf.language, "Language");
  assertUint32(csf.reserved ?? 0, "Reserved header");
  for (const label of csf.labels) assertLabel(label);

  const writer = new BufferWriter();
  writer.writeStringASCII(" FSC");
  writer.writeUint32(csf.version);
  writer.writeUint32(csf.labels.length);
  writer.writeUint32(csf.labels.filter(label => label.hasString !== false).length);
  writer.writeUint32(csf.reserved ?? 0);
  writer.writeUint32(csf.language);

  for (const label of csf.labels) {
    writer.writeStringASCII(" LBL");
    writer.writeUint32(label.hasString === false ? 0 : 1);
    writer.writeUint32(label.name.length);
    writer.writeStringASCII(label.name);
    if (label.hasString === false) continue;

    const hasExtra = labelHasExtraValue(label);
    const utf16Bytes = encodeUTF16LE(label.value);
    for (let i = 0; i < utf16Bytes.length; i++) utf16Bytes[i] ^= 0xFF;

    writer.writeStringASCII(hasExtra ? "WRTS" : " RTS");
    writer.writeUint32(label.value.length);
    writer.writeBytes(utf16Bytes);
    if (hasExtra) {
      const extra = label.extraValue ?? "";
      writer.writeUint32(extra.length);
      writer.writeStringASCII(extra);
    }
  }
  return writer.toUint8Array();
}
