import type {
  AiParamSummary,
  C2paClaimInfo,
  GpsCoordinates,
  MetadataEntry,
  WebpChunkInfo,
} from '@/src/types/metadata';
import { decodeLatin1, decodeUtf8 } from './binaryUtils';
import { parseC2paJumbf, parseTiffExif, parseXmpXml } from './exifParser';
import { parseAiGenerationText } from './aiParamParser';

const WEBP_CHUNK_DESC: Record<string, string> = {
  'VP8 ': 'Lossy VP8 Bitstream',
  VP8L: 'Lossless VP8L Bitstream',
  VP8X: 'Extended WebP Feature Header (Alpha/ICC/EXIF/XMP/Anim)',
  ALPH: 'Separate Alpha Transparency Bitstream',
  ANIM: 'Animation Global Parameters',
  ANMF: 'Animation Frame Data',
  ICCP: 'Embedded ICC Color Profile',
  EXIF: 'Embedded EXIF Metadata',
  'XMP ': 'Embedded XMP Metadata Packet',
  C2PA: 'C2PA Content Credentials Box',
};

export interface ParsedWebpResult {
  width: number;
  height: number;
  hasAlpha: boolean;
  colorType: string;
  chunks: WebpChunkInfo[];
  entries: MetadataEntry[];
  aiParams: AiParamSummary[];
  c2paClaims: C2paClaimInfo[];
  softwareList: string[];
  gps?: GpsCoordinates;
  orientation?: number;
  xmpRawXml?: string;
  iccProfileName?: string;
  metadataByteEstimate: number;
}

export function parseWebp(bytes: Uint8Array): ParsedWebpResult {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: WebpChunkInfo[] = [];
  const entries: MetadataEntry[] = [];
  const aiParams: AiParamSummary[] = [];
  const c2paClaims: C2paClaimInfo[] = [];
  const softwareList: string[] = [];

  let width = 0;
  let height = 0;
  let hasAlpha = false;
  let colorType = 'WebP (VP8)';
  let gps: GpsCoordinates | undefined;
  let orientation: number | undefined;
  let xmpRawXml: string | undefined;
  let iccProfileName: string | undefined;
  let metadataByteEstimate = 0;

  let offset = 12; // skip 'RIFF' + size + 'WEBP'
  let index = 0;

  while (offset + 8 <= bytes.length) {
    const fourCC = decodeLatin1(bytes.subarray(offset, offset + 4));
    const length = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = Math.min(bytes.length, dataStart + length);
    const paddedSize = length + (length % 2 === 1 ? 1 : 0);
    const rawChunkBytes = bytes.subarray(offset, Math.min(bytes.length, dataStart + paddedSize));
    const data = bytes.subarray(dataStart, dataEnd);

    if (fourCC === 'VP8X' && data.length >= 10) {
      const flags = data[0];
      hasAlpha = (flags & 0x10) !== 0;
      width = 1 + (data[4] | (data[5] << 8) | (data[6] << 16));
      height = 1 + (data[7] | (data[8] << 8) | (data[9] << 16));
      colorType = hasAlpha ? 'WebP Extended + Alpha' : 'WebP Extended';
    } else if (fourCC === 'VP8L' && data.length >= 5 && data[0] === 0x2f) {
      const b1 = data[1];
      const b2 = data[2];
      const b3 = data[3];
      const b4 = data[4];
      width = 1 + (((b2 & 0x3f) << 8) | b1);
      height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
      hasAlpha = (b4 & 0x10) !== 0;
      colorType = hasAlpha ? 'WebP Lossless + Alpha' : 'WebP Lossless';
    } else if (fourCC === 'VP8 ' && data.length >= 10) {
      if (data[3] === 0x9d && data[4] === 0x01 && data[5] === 0x2a) {
        const wRaw = data[6] | (data[7] << 8);
        const hRaw = data[8] | (data[9] << 8);
        width = wRaw & 0x3fff;
        height = hRaw & 0x3fff;
      }
      colorType = 'WebP Lossy (VP8)';
    } else if (fourCC === 'ALPH') {
      hasAlpha = true;
    }

    if (fourCC === 'EXIF' || fourCC === 'XMP ' || fourCC === 'ICCP' || fourCC === 'C2PA') {
      metadataByteEstimate += rawChunkBytes.length;
    }

    if (fourCC === 'EXIF') {
      const parsedExif = parseTiffExif(data, `WebP EXIF #${index}`);
      entries.push(...parsedExif.entries);
      softwareList.push(...parsedExif.softwareList);
      if (parsedExif.orientation !== undefined) orientation = parsedExif.orientation;
      if (parsedExif.gps && !gps) gps = parsedExif.gps;

      for (const e of parsedExif.entries) {
        if (e.key === 'UserComment' || e.key === 'ImageDescription') {
          const ai = parseAiGenerationText(e.key, e.value);
          if (ai) {
            aiParams.push(ai);
            e.category = 'ai_params';
            e.group = 'AI Generation Parameters';
            e.risk = 'high';
          }
        }
      }
    } else if (fourCC === 'XMP ') {
      const xml = decodeUtf8(data);
      xmpRawXml = xml;
      const parsedXmp = parseXmpXml(xml, `WebP XMP #${index}`);
      entries.push(...parsedXmp.entries);
      softwareList.push(...parsedXmp.softwareList);
    } else if (fourCC === 'ICCP') {
      iccProfileName = 'Embedded ICC Color Profile';
      entries.push({
        id: `webp-iccp-${index}`,
        category: 'icc',
        group: 'Color Profile (ICC)',
        key: 'ICCP Color Profile',
        value: `Embedded ICC profile (${length} bytes)`,
        risk: 'info',
        removable: true,
        byteSize: rawChunkBytes.length,
        sourceContainer: 'WebP ICCP',
      });
    } else if (fourCC === 'C2PA' || fourCC === 'JUMB') {
      const claim = parseC2paJumbf(data, `WebP ${fourCC} #${index}`);
      c2paClaims.push(claim);
      entries.push({
        id: `webp-c2pa-${index}`,
        category: 'c2pa',
        group: 'C2PA Content Credentials',
        key: `${fourCC} Provenance Chunk`,
        value:
          [
            claim.claimGenerator ? `Generator: ${claim.claimGenerator}` : null,
            claim.digitalSourceType ? `Source Type: ${claim.digitalSourceType}` : null,
          ]
            .filter(Boolean)
            .join(' · ') || `C2PA Chunk (${length} bytes)`,
        risk: 'medium',
        removable: true,
        byteSize: rawChunkBytes.length,
        sourceContainer: `WebP ${fourCC}`,
      });
    }

    chunks.push({
      index: index++,
      fourCC,
      length,
      offset,
      description: WEBP_CHUNK_DESC[fourCC] ?? 'WebP RIFF Chunk',
      rawChunkBytes,
    });

    offset = dataStart + paddedSize;
  }

  return {
    width,
    height,
    hasAlpha,
    colorType,
    chunks,
    entries,
    aiParams,
    c2paClaims,
    softwareList: Array.from(new Set(softwareList)),
    gps,
    orientation,
    xmpRawXml,
    iccProfileName,
    metadataByteEstimate,
  };
}
