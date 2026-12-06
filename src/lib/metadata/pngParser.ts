import type {
  AiParamSummary,
  C2paClaimInfo,
  GpsCoordinates,
  MetadataEntry,
  PngChunkInfo,
} from '@/src/types/metadata';
import {
  decodeLatin1,
  decodeUtf8,
  inflateZlib,
  toHex,
} from './binaryUtils';
import { parseC2paJumbf, parseTiffExif, parseXmpXml } from './exifParser';
import { isAiRelevantKey, parseAiGenerationText } from './aiParamParser';

const CHUNK_DESCRIPTIONS: Record<string, string> = {
  IHDR: 'Image Header (dimensions, bit depth, color type)',
  PLTE: 'Color Palette Table',
  IDAT: 'Compressed Pixel Data',
  IEND: 'Image End Marker',
  tRNS: 'Transparency Alpha Table',
  gAMA: 'Image Gamma Value',
  cHRM: 'Primary Chromaticities & White Point',
  sRGB: 'Standard RGB Rendering Intent',
  iCCP: 'Embedded ICC Color Profile',
  pHYs: 'Physical Pixel Dimensions (DPI)',
  tIME: 'Last Modification Timestamp',
  tEXt: 'Uncompressed Latin-1 Text Metadata',
  zTXt: 'Zlib-Compressed Text Metadata',
  iTXt: 'International UTF-8 Text / XMP / JSON Metadata',
  eXIf: 'Embedded EXIF Metadata Block',
  caBX: 'C2PA Content Credentials JUMBF Box',
  c2pa: 'C2PA Provenance Chunk',
  bKGD: 'Default Background Color',
  sBIT: 'Significant Bits',
  acTL: 'APNG Animation Control',
  fcTL: 'APNG Frame Control',
  fdAT: 'APNG Frame Data',
};

const COLOR_TYPES: Record<number, string> = {
  0: 'Grayscale',
  2: 'RGB (Truecolor)',
  3: 'Indexed Palette',
  4: 'Grayscale + Alpha',
  6: 'RGBA (Truecolor + Alpha)',
};

export interface ParsedPngResult {
  width: number;
  height: number;
  bitDepth: number;
  colorType: string;
  hasAlpha: boolean;
  chunks: PngChunkInfo[];
  entries: MetadataEntry[];
  aiParams: AiParamSummary[];
  c2paClaims: C2paClaimInfo[];
  softwareList: string[];
  gps?: GpsCoordinates;
  xmpRawXml?: string;
  iccProfileName?: string;
  metadataByteEstimate: number;
}

export async function parsePng(bytes: Uint8Array): Promise<ParsedPngResult> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PngChunkInfo[] = [];
  const entries: MetadataEntry[] = [];
  const aiParams: AiParamSummary[] = [];
  const c2paClaims: C2paClaimInfo[] = [];
  const softwareList: string[] = [];

  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorTypeCode = 6;
  let hasAlpha = false;
  let gps: GpsCoordinates | undefined;
  let xmpRawXml: string | undefined;
  let iccProfileName: string | undefined;
  let metadataByteEstimate = 0;

  let offset = 8; // skip 8-byte PNG signature
  let index = 0;

  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const type = decodeLatin1(bytes.subarray(offset + 4, offset + 8));
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) break;

    const data = bytes.subarray(dataStart, dataEnd);
    const crc = view.getUint32(dataEnd, false);
    const rawChunkBytes = bytes.subarray(offset, dataEnd + 4);
    const critical = type[0] >= 'A' && type[0] <= 'Z';

    let keyword: string | undefined;
    let decodedText: string | undefined;

    if (type === 'IHDR' && length >= 13) {
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
      bitDepth = data[8];
      colorTypeCode = data[9];
      if (colorTypeCode === 4 || colorTypeCode === 6) hasAlpha = true;
    } else if (type === 'tRNS') {
      hasAlpha = true;
    }

    if (type !== 'IHDR' && type !== 'PLTE' && type !== 'IDAT' && type !== 'IEND' && type !== 'tRNS') {
      metadataByteEstimate += rawChunkBytes.length;
    }

    if (type === 'tEXt') {
      const nullIdx = data.indexOf(0);
      if (nullIdx !== -1) {
        keyword = decodeLatin1(data.subarray(0, nullIdx));
        decodedText = decodeLatin1(data.subarray(nullIdx + 1));
      }
    } else if (type === 'zTXt') {
      const nullIdx = data.indexOf(0);
      if (nullIdx !== -1 && nullIdx + 2 <= data.length) {
        keyword = decodeLatin1(data.subarray(0, nullIdx));
        const compressed = data.subarray(nullIdx + 2);
        const inflated = await inflateZlib(compressed);
        if (inflated) {
          decodedText = decodeLatin1(inflated);
        } else {
          decodedText = `[Compressed zlib stream, ${compressed.length} bytes]`;
        }
      }
    } else if (type === 'iTXt') {
      const nullIdx = data.indexOf(0);
      if (nullIdx !== -1 && nullIdx + 3 <= data.length) {
        keyword = decodeLatin1(data.subarray(0, nullIdx));
        const compFlag = data[nullIdx + 1];
        let cursor = nullIdx + 3; // skip compFlag + compMethod
        const langEnd = data.indexOf(0, cursor);
        if (langEnd !== -1) {
          cursor = langEnd + 1;
          const transEnd = data.indexOf(0, cursor);
          if (transEnd !== -1) {
            cursor = transEnd + 1;
            const payload = data.subarray(cursor);
            if (compFlag === 1) {
              const inflated = await inflateZlib(payload);
              decodedText = inflated
                ? decodeUtf8(inflated)
                : `[Compressed UTF-8 text, ${payload.length} bytes]`;
            } else {
              decodedText = decodeUtf8(payload);
            }
          }
        }
      }
    } else if (type === 'eXIf') {
      const parsedExif = parseTiffExif(data, `PNG eXIf #${index}`);
      entries.push(...parsedExif.entries);
      softwareList.push(...parsedExif.softwareList);
      if (parsedExif.gps && !gps) gps = parsedExif.gps;
    } else if (type === 'caBX' || type === 'c2pa') {
      const claim = parseC2paJumbf(data, `PNG ${type} chunk #${index}`);
      c2paClaims.push(claim);
      entries.push({
        id: `png-c2pa-${index}`,
        category: 'c2pa',
        group: 'C2PA Content Credentials',
        key: `${type} Provenance Box`,
        value: [
          claim.claimGenerator ? `Generator: ${claim.claimGenerator}` : null,
          claim.digitalSourceType ? `Source Type: ${claim.digitalSourceType}` : null,
          claim.actions.length ? `Actions: ${claim.actions.join(', ')}` : null,
        ]
          .filter(Boolean)
          .join(' · ') || `C2PA JUMBF Box (${length} bytes)`,
        risk: 'medium',
        removable: true,
        byteSize: rawChunkBytes.length,
        sourceContainer: `PNG ${type}`,
      });
    } else if (type === 'iCCP') {
      const nullIdx = data.indexOf(0);
      if (nullIdx !== -1) {
        iccProfileName = decodeLatin1(data.subarray(0, nullIdx)) || 'Embedded ICC Profile';
        entries.push({
          id: `png-iccp-${index}`,
          category: 'icc',
          group: 'Color Profile (ICC)',
          key: 'ICC Profile Name',
          value: `${iccProfileName} (${length} bytes)`,
          risk: 'info',
          removable: true,
          byteSize: rawChunkBytes.length,
          sourceContainer: 'PNG iCCP',
        });
      }
    } else if (type === 'pHYs' && length === 9) {
      const pv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const pxPerUnitX = pv.getUint32(0, false);
      const pxPerUnitY = pv.getUint32(4, false);
      const unit = data[8];
      const dpiText =
        unit === 1
          ? `${Math.round(pxPerUnitX * 0.0254)} × ${Math.round(pxPerUnitY * 0.0254)} DPI`
          : `${pxPerUnitX} × ${pxPerUnitY} px/unit`;
      entries.push({
        id: `png-phys-${index}`,
        category: 'png_chunk',
        group: 'PNG Ancillary Chunks',
        key: 'pHYs (Physical Resolution)',
        value: dpiText,
        risk: 'info',
        removable: true,
        byteSize: rawChunkBytes.length,
        sourceContainer: 'PNG pHYs',
      });
    } else if (type === 'tIME' && length === 7) {
      const tv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const year = tv.getUint16(0, false);
      const month = String(data[2]).padStart(2, '0');
      const day = String(data[3]).padStart(2, '0');
      const hour = String(data[4]).padStart(2, '0');
      const min = String(data[5]).padStart(2, '0');
      const sec = String(data[6]).padStart(2, '0');
      entries.push({
        id: `png-time-${index}`,
        category: 'png_chunk',
        group: 'PNG Ancillary Chunks',
        key: 'tIME (Last Modified)',
        value: `${year}-${month}-${day} ${hour}:${min}:${sec} UTC`,
        risk: 'medium',
        removable: true,
        byteSize: rawChunkBytes.length,
        sourceContainer: 'PNG tIME',
      });
    }

    // Process text payload from tEXt / zTXt / iTXt
    if (keyword && decodedText !== undefined) {
      if (keyword === 'XML:com.adobe.xmp' || decodedText.includes('<x:xmpmeta')) {
        xmpRawXml = decodedText;
        const parsedXmp = parseXmpXml(decodedText, `PNG ${type} (${keyword})`);
        entries.push(...parsedXmp.entries);
        softwareList.push(...parsedXmp.softwareList);
      } else {
        const parsedAi = parseAiGenerationText(keyword, decodedText);
        if (parsedAi) {
          aiParams.push(parsedAi);
        }

        const lowerK = keyword.toLowerCase();
        const isSoftware =
          lowerK === 'software' || lowerK === 'source' || lowerK.includes('creator');
        if (isSoftware && decodedText.trim()) {
          softwareList.push(decodedText.trim());
        }

        const isAiKey = Boolean(parsedAi) || isAiRelevantKey(keyword);
        entries.push({
          id: `png-text-${index}`,
          category: parsedAi
            ? 'ai_params'
            : isSoftware
            ? 'software'
            : 'png_chunk',
          group: parsedAi
            ? 'AI Generation Parameters'
            : `PNG Text Chunks (${type})`,
          key: keyword,
          value: decodedText,
          risk: parsedAi || lowerK.includes('author') ? 'high' : isAiKey ? 'medium' : 'low',
          removable: true,
          byteSize: rawChunkBytes.length,
          sourceContainer: `PNG ${type} #${index}`,
        });
      }
    }

    chunks.push({
      index,
      type,
      length,
      offset,
      crcHex: toHex(crc, 8),
      critical,
      description: CHUNK_DESCRIPTIONS[type] ?? (critical ? 'Critical PNG Chunk' : 'Ancillary PNG Chunk'),
      keyword,
      decodedText,
      rawChunkBytes,
    });

    index++;
    offset = dataEnd + 4;
    if (type === 'IEND') break;
  }

  return {
    width,
    height,
    bitDepth,
    colorType: COLOR_TYPES[colorTypeCode] ?? `Color Type ${colorTypeCode}`,
    hasAlpha,
    chunks,
    entries,
    aiParams,
    c2paClaims,
    softwareList: Array.from(new Set(softwareList)),
    gps,
    xmpRawXml,
    iccProfileName,
    metadataByteEstimate,
  };
}
