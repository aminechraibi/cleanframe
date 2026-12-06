import type {
  C2paClaimInfo,
  GpsCoordinates,
  MetadataEntry,
  MetadataRiskLevel,
} from '@/src/types/metadata';
import { decodeLatin1, decodeUtf8 } from './binaryUtils';

const IFD0_TAGS: Record<number, { name: string; risk?: MetadataRiskLevel }> = {
  0x010e: { name: 'ImageDescription', risk: 'low' },
  0x010f: { name: 'Make', risk: 'medium' },
  0x0110: { name: 'Model', risk: 'medium' },
  0x0112: { name: 'Orientation', risk: 'info' },
  0x011a: { name: 'XResolution', risk: 'info' },
  0x011b: { name: 'YResolution', risk: 'info' },
  0x0128: { name: 'ResolutionUnit', risk: 'info' },
  0x0131: { name: 'Software', risk: 'medium' },
  0x0132: { name: 'DateTime', risk: 'medium' },
  0x013b: { name: 'Artist', risk: 'high' },
  0x013c: { name: 'HostComputer', risk: 'high' },
  0x0213: { name: 'YCbCrPositioning', risk: 'info' },
  0x8298: { name: 'Copyright', risk: 'low' },
  0xa430: { name: 'CameraOwnerName', risk: 'high' },
  0xa431: { name: 'BodySerialNumber', risk: 'high' },
};

const EXIF_TAGS: Record<number, { name: string; risk?: MetadataRiskLevel }> = {
  0x829a: { name: 'ExposureTime', risk: 'low' },
  0x829d: { name: 'FNumber', risk: 'low' },
  0x8822: { name: 'ExposureProgram', risk: 'info' },
  0x8827: { name: 'ISOSpeedRatings', risk: 'low' },
  0x9000: { name: 'ExifVersion', risk: 'info' },
  0x9003: { name: 'DateTimeOriginal', risk: 'medium' },
  0x9004: { name: 'DateTimeDigitized', risk: 'medium' },
  0x9010: { name: 'OffsetTime', risk: 'medium' },
  0x9011: { name: 'OffsetTimeOriginal', risk: 'medium' },
  0x9201: { name: 'ShutterSpeedValue', risk: 'info' },
  0x9202: { name: 'ApertureValue', risk: 'info' },
  0x9204: { name: 'ExposureBiasValue', risk: 'info' },
  0x9207: { name: 'MeteringMode', risk: 'info' },
  0x9209: { name: 'Flash', risk: 'info' },
  0x920a: { name: 'FocalLength', risk: 'low' },
  0x927c: { name: 'MakerNote', risk: 'high' },
  0x9286: { name: 'UserComment', risk: 'medium' },
  0x9290: { name: 'SubSecTime', risk: 'low' },
  0x9291: { name: 'SubSecTimeOriginal', risk: 'low' },
  0xa001: { name: 'ColorSpace', risk: 'info' },
  0xa002: { name: 'PixelXDimension', risk: 'info' },
  0xa003: { name: 'PixelYDimension', risk: 'info' },
  0xa402: { name: 'ExposureMode', risk: 'info' },
  0xa403: { name: 'WhiteBalance', risk: 'info' },
  0xa405: { name: 'FocalLengthIn35mmFilm', risk: 'low' },
  0xa420: { name: 'ImageUniqueID', risk: 'high' },
  0xa430: { name: 'CameraOwnerName', risk: 'high' },
  0xa431: { name: 'BodySerialNumber', risk: 'high' },
  0xa432: { name: 'LensSpecification', risk: 'low' },
  0xa433: { name: 'LensMake', risk: 'low' },
  0xa434: { name: 'LensModel', risk: 'medium' },
  0xa435: { name: 'LensSerialNumber', risk: 'high' },
};

const GPS_TAGS: Record<number, string> = {
  0x0000: 'GPSVersionID',
  0x0001: 'GPSLatitudeRef',
  0x0002: 'GPSLatitude',
  0x0003: 'GPSLongitudeRef',
  0x0004: 'GPSLongitude',
  0x0005: 'GPSAltitudeRef',
  0x0006: 'GPSAltitude',
  0x0007: 'GPSTimeStamp',
  0x000c: 'GPSSpeedRef',
  0x000d: 'GPSSpeed',
  0x0010: 'GPSImgDirectionRef',
  0x0011: 'GPSImgDirection',
  0x001b: 'GPSProcessingMethod',
  0x001d: 'GPSDateStamp',
  0x001f: 'GPSHPositioningError',
};

const TYPE_SIZES: Record<number, number> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  6: 1, // SBYTE
  7: 1, // UNDEFINED
  8: 2, // SSHORT
  9: 4, // SLONG
  10: 8, // SRATIONAL
  11: 4, // FLOAT
  12: 8, // DOUBLE
};

function readTagValue(
  view: DataView,
  tiffStart: number,
  entryOffset: number,
  littleEndian: boolean
): { raw: unknown; formatted: string; numericArray?: number[] } {
  const type = view.getUint16(entryOffset + 2, littleEndian);
  const count = view.getUint32(entryOffset + 4, littleEndian);
  const typeSize = TYPE_SIZES[type] ?? 1;
  const totalBytes = count * typeSize;

  let valueOffset = entryOffset + 8;
  if (totalBytes > 4) {
    const rel = view.getUint32(entryOffset + 8, littleEndian);
    valueOffset = tiffStart + rel;
  }

  if (valueOffset < 0 || valueOffset + totalBytes > view.byteLength) {
    return { raw: null, formatted: '[Out-of-bounds]' };
  }

  const slice = new Uint8Array(view.buffer, view.byteOffset + valueOffset, totalBytes);

  if (type === 2) {
    const str = decodeUtf8(slice).replace(/\0+$/g, '').trim();
    return { raw: str, formatted: str };
  }

  if (type === 7) {
    // UNDEFINED (e.g., UserComment or ExifVersion or MakerNote)
    if (totalBytes >= 8) {
      const prefix = decodeLatin1(slice.subarray(0, 8));
      if (prefix.startsWith('ASCII\0')) {
        const text = decodeUtf8(slice.subarray(8)).replace(/\0+$/g, '').trim();
        return { raw: text, formatted: text };
      }
      if (prefix.startsWith('UNICODE\0')) {
        try {
          const text = new TextDecoder(littleEndian ? 'utf-16le' : 'utf-16be')
            .decode(slice.subarray(8))
            .replace(/\0+$/g, '')
            .trim();
          return { raw: text, formatted: text };
        } catch {
          // fallback
        }
      }
    }
    const printable = decodeLatin1(slice).replace(/[^\x20-\x7E]/g, '');
    if (printable.length > 3 && totalBytes <= 64) {
      return { raw: printable, formatted: printable };
    }
    return { raw: slice, formatted: `Binary (${totalBytes} bytes)` };
  }

  const nums: number[] = [];
  const limit = Math.min(count, 16);
  for (let i = 0; i < limit; i++) {
    const pos = valueOffset + i * typeSize;
    if (type === 1) nums.push(view.getUint8(pos));
    else if (type === 6) nums.push(view.getInt8(pos));
    else if (type === 3) nums.push(view.getUint16(pos, littleEndian));
    else if (type === 8) nums.push(view.getInt16(pos, littleEndian));
    else if (type === 4) nums.push(view.getUint32(pos, littleEndian));
    else if (type === 9) nums.push(view.getInt32(pos, littleEndian));
    else if (type === 5) {
      const num = view.getUint32(pos, littleEndian);
      const den = view.getUint32(pos + 4, littleEndian);
      nums.push(den === 0 ? 0 : num / den);
    } else if (type === 10) {
      const num = view.getInt32(pos, littleEndian);
      const den = view.getInt32(pos + 4, littleEndian);
      nums.push(den === 0 ? 0 : num / den);
    }
  }

  if (nums.length === 1) {
    const v = nums[0];
    const formatted = Number.isInteger(v) ? String(v) : v.toFixed(4).replace(/\.?0+$/, '');
    return { raw: v, formatted, numericArray: nums };
  }

  return {
    raw: nums,
    formatted: nums.map((n) => (Number.isInteger(n) ? String(n) : n.toFixed(3))).join(', '),
    numericArray: nums,
  };
}

function formatExifSpecial(tagName: string, formatted: string, raw: unknown): string {
  if (tagName === 'ExposureTime' && typeof raw === 'number' && raw > 0 && raw < 1) {
    return `1/${Math.round(1 / raw)} s`;
  }
  if (tagName === 'FNumber' && typeof raw === 'number') {
    return `f/${Number(raw.toFixed(2))}`;
  }
  if (tagName === 'FocalLength' && typeof raw === 'number') {
    return `${Number(raw.toFixed(1))} mm`;
  }
  if (tagName === 'Orientation' && typeof raw === 'number') {
    const map: Record<number, string> = {
      1: '1 (Normal)',
      2: '2 (Mirrored Horizontal)',
      3: '3 (Rotated 180°)',
      4: '4 (Mirrored Vertical)',
      5: '5 (Mirrored Horizontal + 270° CW)',
      6: '6 (Rotated 90° CW)',
      7: '7 (Mirrored Horizontal + 90° CW)',
      8: '8 (Rotated 270° CW)',
    };
    return map[raw] ?? formatted;
  }
  return formatted;
}

export interface ParsedExifOutput {
  entries: MetadataEntry[];
  orientation?: number;
  gps?: GpsCoordinates;
  softwareList: string[];
}

export function parseTiffExif(
  bytes: Uint8Array,
  sourceContainer = 'EXIF'
): ParsedExifOutput {
  const entries: MetadataEntry[] = [];
  const softwareList: string[] = [];
  let orientation: number | undefined;

  if (bytes.length < 8) {
    return { entries, softwareList };
  }

  // Handle optional 'Exif\0\0' header if present
  let tiffStart = 0;
  if (
    bytes[0] === 0x45 &&
    bytes[1] === 0x78 &&
    bytes[2] === 0x69 &&
    bytes[3] === 0x66 &&
    bytes[4] === 0x00 &&
    bytes[5] === 0x00
  ) {
    tiffStart = 6;
  }

  if (tiffStart + 8 > bytes.length) return { entries, softwareList };

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const endianMarker = view.getUint16(tiffStart, false);
  const littleEndian = endianMarker === 0x4949; // 'II'
  if (!littleEndian && endianMarker !== 0x4d4d) {
    return { entries, softwareList };
  }

  const magic42 = view.getUint16(tiffStart + 2, littleEndian);
  if (magic42 !== 42) return { entries, softwareList };

  const ifd0Rel = view.getUint32(tiffStart + 4, littleEndian);
  let exifIfdOffset: number | null = null;
  let gpsIfdOffset: number | null = null;

  const gpsRaw: {
    lat?: number[];
    latRef?: string;
    lon?: number[];
    lonRef?: string;
    alt?: number;
  } = {};

  const parseIfd = (
    ifdOffset: number,
    groupName: string,
    dict: Record<number, { name: string; risk?: MetadataRiskLevel }>,
    category: 'exif' | 'gps'
  ) => {
    const absOffset = tiffStart + ifdOffset;
    if (absOffset < tiffStart || absOffset + 2 > view.byteLength) return;
    const count = view.getUint16(absOffset, littleEndian);
    if (count > 512) return;

    for (let i = 0; i < count; i++) {
      const entryOffset = absOffset + 2 + i * 12;
      if (entryOffset + 12 > view.byteLength) break;

      const tagId = view.getUint16(entryOffset, littleEndian);
      if (tagId === 0x8769) {
        exifIfdOffset = view.getUint32(entryOffset + 8, littleEndian);
        continue;
      }
      if (tagId === 0x8825) {
        gpsIfdOffset = view.getUint32(entryOffset + 8, littleEndian);
        continue;
      }

      const info = dict[tagId];
      const tagName = info?.name ?? `Tag_0x${tagId.toString(16).toUpperCase().padStart(4, '0')}`;
      const val = readTagValue(view, tiffStart, entryOffset, littleEndian);
      if (!val.formatted) continue;

      const displayValue = formatExifSpecial(tagName, val.formatted, val.raw);

      if (tagId === 0x0112 && typeof val.raw === 'number') {
        orientation = val.raw;
      }
      if (tagId === 0x0131 && typeof val.raw === 'string' && val.raw) {
        softwareList.push(val.raw);
      }

      if (category === 'gps') {
        if (tagId === 0x0001 && typeof val.raw === 'string') gpsRaw.latRef = val.raw;
        if (tagId === 0x0002 && val.numericArray) gpsRaw.lat = val.numericArray;
        if (tagId === 0x0003 && typeof val.raw === 'string') gpsRaw.lonRef = val.raw;
        if (tagId === 0x0004 && val.numericArray) gpsRaw.lon = val.numericArray;
        if (tagId === 0x0006 && typeof val.raw === 'number') gpsRaw.alt = val.raw;
      }

      const type = view.getUint16(entryOffset + 2, littleEndian);
      const cnt = view.getUint32(entryOffset + 4, littleEndian);
      const byteSize = 12 + (cnt * (TYPE_SIZES[type] ?? 1) > 4 ? cnt * (TYPE_SIZES[type] ?? 1) : 0);

      entries.push({
        id: `${sourceContainer}-${groupName}-0x${tagId.toString(16)}-${i}`,
        category: tagId === 0x0131 ? 'software' : category,
        group: groupName,
        key: tagName,
        value: displayValue,
        risk: category === 'gps' ? 'high' : info?.risk ?? 'low',
        removable: true,
        byteSize,
        sourceContainer,
        tagId,
      });
    }
  };

  parseIfd(ifd0Rel, 'EXIF IFD0', IFD0_TAGS, 'exif');
  if (exifIfdOffset !== null) {
    parseIfd(exifIfdOffset, 'EXIF SubIFD', EXIF_TAGS, 'exif');
  }
  if (gpsIfdOffset !== null) {
    const gpsDict: Record<number, { name: string; risk?: MetadataRiskLevel }> = {};
    for (const [k, v] of Object.entries(GPS_TAGS)) {
      gpsDict[Number(k)] = { name: v, risk: 'high' };
    }
    parseIfd(gpsIfdOffset, 'GPS Location', gpsDict, 'gps');
  }

  let gps: GpsCoordinates | undefined;
  if (gpsRaw.lat && gpsRaw.lat.length >= 3 && gpsRaw.lon && gpsRaw.lon.length >= 3) {
    let lat = gpsRaw.lat[0] + gpsRaw.lat[1] / 60 + gpsRaw.lat[2] / 3600;
    let lon = gpsRaw.lon[0] + gpsRaw.lon[1] / 60 + gpsRaw.lon[2] / 3600;
    if (gpsRaw.latRef?.toUpperCase().startsWith('S')) lat = -lat;
    if (gpsRaw.lonRef?.toUpperCase().startsWith('W')) lon = -lon;
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      gps = {
        latitude: lat,
        longitude: lon,
        altitude: gpsRaw.alt,
        formatted: `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? 'E' : 'W'}`,
      };
    }
  }

  return { entries, orientation, gps, softwareList };
}

const IPTC_DATASET_NAMES: Record<number, { name: string; risk: MetadataRiskLevel }> = {
  5: { name: 'ObjectName (Title)', risk: 'low' },
  25: { name: 'Keywords', risk: 'low' },
  55: { name: 'DateCreated', risk: 'medium' },
  60: { name: 'TimeCreated', risk: 'medium' },
  62: { name: 'DigitalCreationDate', risk: 'medium' },
  80: { name: 'By-line (Creator)', risk: 'high' },
  85: { name: 'By-lineTitle', risk: 'medium' },
  90: { name: 'City', risk: 'high' },
  92: { name: 'Sublocation', risk: 'high' },
  95: { name: 'Province-State', risk: 'high' },
  101: { name: 'Country', risk: 'medium' },
  103: { name: 'OriginalTransmissionRef', risk: 'medium' },
  105: { name: 'Headline', risk: 'low' },
  110: { name: 'Credit', risk: 'medium' },
  115: { name: 'Source', risk: 'medium' },
  116: { name: 'CopyrightNotice', risk: 'low' },
  120: { name: 'Caption-Abstract', risk: 'low' },
  122: { name: 'Writer-Editor', risk: 'medium' },
};

export function parseIptcApp13(bytes: Uint8Array, sourceContainer = 'APP13'): MetadataEntry[] {
  const entries: MetadataEntry[] = [];
  // Scan for Photoshop 8BIM resource 0x0404 (IPTC-NAA record)
  let offset = 0;
  // Skip 'Photoshop 3.0\0' if present
  const headerStr = decodeLatin1(bytes.subarray(0, Math.min(14, bytes.length)));
  if (headerStr.startsWith('Photoshop 3.0')) {
    offset = 14;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  while (offset + 12 <= bytes.length) {
    const sig = decodeLatin1(bytes.subarray(offset, offset + 4));
    if (sig !== '8BIM') {
      offset++;
      continue;
    }
    const resourceId = view.getUint16(offset + 4, false);
    const nameLen = bytes[offset + 6];
    const namePadded = nameLen + 1 + ((nameLen + 1) % 2 === 1 ? 1 : 0);
    const sizeOffset = offset + 6 + namePadded;
    if (sizeOffset + 4 > bytes.length) break;
    const dataSize = view.getUint32(sizeOffset, false);
    const dataStart = sizeOffset + 4;
    const dataEnd = Math.min(bytes.length, dataStart + dataSize);

    if (resourceId === 0x0404) {
      let p = dataStart;
      let idx = 0;
      while (p + 5 <= dataEnd) {
        if (bytes[p] !== 0x1c) {
          p++;
          continue;
        }
        const record = bytes[p + 1];
        const dataset = bytes[p + 2];
        const len = (bytes[p + 3] << 8) | bytes[p + 4];
        p += 5;
        if (p + len > dataEnd) break;
        if (record === 2) {
          const val = decodeUtf8(bytes.subarray(p, p + len)).trim();
          const info = IPTC_DATASET_NAMES[dataset];
          if (val) {
            entries.push({
              id: `iptc-${dataset}-${idx++}`,
              category: 'iptc',
              group: 'IPTC-IIM',
              key: info?.name ?? `IPTC Dataset 2:${dataset}`,
              value: val,
              risk: info?.risk ?? 'low',
              removable: true,
              byteSize: len + 5,
              sourceContainer,
            });
          }
        }
        p += len;
      }
    }

    offset = dataEnd + (dataSize % 2 === 1 ? 1 : 0);
  }

  return entries;
}

export function parseXmpXml(
  xmlString: string,
  sourceContainer = 'XMP'
): { entries: MetadataEntry[]; softwareList: string[]; digitalSourceType?: string } {
  const entries: MetadataEntry[] = [];
  const softwareList: string[] = [];
  let digitalSourceType: string | undefined;

  try {
    const cleanXml = xmlString.replace(/^\uFEFF/, '').trim();
    const startIdx = cleanXml.indexOf('<');
    if (startIdx === -1) return { entries, softwareList };
    const doc = new DOMParser().parseFromString(cleanXml.slice(startIdx), 'application/xml');
    if (doc.querySelector('parsererror')) {
      entries.push({
        id: `${sourceContainer}-raw`,
        category: 'xmp',
        group: 'XMP Packet',
        key: 'Raw XMP Payload',
        value: cleanXml.slice(0, 500),
        risk: 'medium',
        removable: true,
        byteSize: xmlString.length,
        sourceContainer,
      });
      return { entries, softwareList };
    }

    let idx = 0;
    const seen = new Set<string>();
    const addEntry = (key: string, value: string) => {
      const trimmed = value.trim();
      if (!trimmed || trimmed.length > 2000) return;
      const sig = `${key}=${trimmed}`;
      if (seen.has(sig)) return;
      seen.add(sig);

      const lowerKey = key.toLowerCase();
      let risk: MetadataRiskLevel = 'low';
      if (
        lowerKey.includes('gps') ||
        lowerKey.includes('creator') ||
        lowerKey.includes('author') ||
        lowerKey.includes('serial') ||
        lowerKey.includes('documentid') ||
        lowerKey.includes('instanceid')
      ) {
        risk = 'high';
      } else if (
        lowerKey.includes('creatortool') ||
        lowerKey.includes('software') ||
        lowerKey.includes('digitalsourcetype') ||
        lowerKey.includes('date')
      ) {
        risk = 'medium';
      }

      if (lowerKey.includes('creatortool') || lowerKey.includes('softwareagent')) {
        softwareList.push(trimmed);
      }
      if (lowerKey.includes('digitalsourcetype')) {
        digitalSourceType = trimmed;
      }

      entries.push({
        id: `xmp-${idx++}`,
        category: lowerKey.includes('digitalsourcetype') ? 'c2pa' : 'xmp',
        group: 'XMP Metadata',
        key,
        value: trimmed,
        risk,
        removable: true,
        sourceContainer,
      });
    };

    const allNodes = doc.getElementsByTagName('*');
    for (let i = 0; i < allNodes.length; i++) {
      const el = allNodes[i];
      const tagName = el.tagName;

      // Attributes on rdf:Description and others
      for (let a = 0; a < el.attributes.length; a++) {
        const attr = el.attributes[a];
        if (
          attr.name.startsWith('xmlns') ||
          attr.name === 'rdf:about' ||
          attr.name === 'xml:lang'
        ) {
          continue;
        }
        addEntry(attr.name, attr.value);
      }

      // Leaf text elements
      if (el.children.length === 0 && el.textContent && el.textContent.trim()) {
        if (tagName === 'rdf:li') {
          const parentTag = el.parentElement?.parentElement?.tagName ?? 'rdf:List';
          addEntry(parentTag, el.textContent);
        } else if (!tagName.startsWith('rdf:')) {
          addEntry(tagName, el.textContent);
        }
      }
    }
  } catch {
    // ignore malformed xml
  }

  return { entries, softwareList, digitalSourceType };
}

/**
 * Extracts readable metadata strings and C2PA JUMBF claims from binary C2PA / JUMBF boxes
 * (found in PNG `caBX`/`c2pa`, JPEG `APP11` JP boxes, or WebP chunks).
 */
export function parseC2paJumbf(bytes: Uint8Array, source: string): C2paClaimInfo {
  const ascii = decodeUtf8(bytes).replace(/[^\x20-\x7E\n]/g, ' ');
  const compact = ascii.replace(/\s{2,}/g, ' ').trim();

  const claim: C2paClaimInfo = {
    source,
    actions: [],
    assertions: [],
    rawSnippets: [],
  };

  // Detect known digitalSourceType URIs
  const dstMatch = compact.match(
    /https?:\/\/cv\.iptc\.org\/newscodes\/digitalsourcetype\/([A-Za-z0-9_-]+)/i
  );
  if (dstMatch) {
    claim.digitalSourceType = dstMatch[1];
  } else if (/trainedAlgorithmicMedia/i.test(compact)) {
    claim.digitalSourceType = 'trainedAlgorithmicMedia';
  } else if (/digitalCapture/i.test(compact)) {
    claim.digitalSourceType = 'digitalCapture';
  }

  // Detect claim_generator or software agent strings
  const genMatch = compact.match(
    /(?:claim_generator["':\s]+|softwareAgent["':\s]+)([A-Za-z0-9 ._/-]{3,64})/i
  );
  if (genMatch) {
    claim.claimGenerator = genMatch[1].trim();
  } else {
    const knownGenerators = [
      'OpenAI',
      'ChatGPT',
      'DALL-E',
      'Adobe Firefly',
      'Adobe Photoshop',
      'Google Imagen',
      'Google Generative AI',
      'Made with Google AI',
      'Bing Image Creator',
      'Microsoft Designer',
      'Leica',
      'Sony',
      'Truepic',
      'Content Credentials',
      'c2pa-rs',
    ];
    for (const g of knownGenerators) {
      if (compact.toLowerCase().includes(g.toLowerCase())) {
        claim.claimGenerator = g;
        break;
      }
    }
  }

  // Detect actions (c2pa.created, c2pa.edited, etc.)
  const actionMatches = compact.match(/c2pa\.[a-z_]+/gi);
  if (actionMatches) {
    claim.actions = Array.from(new Set(actionMatches)).slice(0, 12);
  }

  // Detect JSON-like snippets or CBOR readable keys
  const assertionCandidates = [
    'c2pa.actions',
    'c2pa.hash.data',
    'stds.schema-org.CreativeWork',
    'stds.iptc.photo-metadata',
    'stds.exif',
    'c2pa.training-mining',
  ];
  for (const label of assertionCandidates) {
    if (compact.includes(label)) {
      claim.assertions.push(label);
    }
  }

  if (compact.length > 0) {
    claim.rawSnippets.push(compact.slice(0, 360));
  }

  return claim;
}
