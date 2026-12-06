import type {
  AiParamSummary,
  C2paClaimInfo,
  GpsCoordinates,
  JpegSegmentInfo,
  MetadataEntry,
} from '@/src/types/metadata';
import { decodeLatin1, decodeUtf8, toHex } from './binaryUtils';
import {
  parseC2paJumbf,
  parseIptcApp13,
  parseTiffExif,
  parseXmpXml,
} from './exifParser';
import { parseAiGenerationText } from './aiParamParser';

const MARKER_NAMES: Record<number, { name: string; desc: string }> = {
  0xd8: { name: 'SOI', desc: 'Start of Image' },
  0xd9: { name: 'EOI', desc: 'End of Image' },
  0xda: { name: 'SOS', desc: 'Start of Scan (Entropy-Coded Image Stream)' },
  0xdb: { name: 'DQT', desc: 'Define Quantization Table' },
  0xc0: { name: 'SOF0', desc: 'Baseline DCT Frame Header' },
  0xc1: { name: 'SOF1', desc: 'Extended Sequential DCT Frame Header' },
  0xc2: { name: 'SOF2', desc: 'Progressive DCT Frame Header' },
  0xc4: { name: 'DHT', desc: 'Define Huffman Table' },
  0xdd: { name: 'DRI', desc: 'Define Restart Interval' },
  0xe0: { name: 'APP0', desc: 'JFIF / JFXX Header' },
  0xe1: { name: 'APP1', desc: 'EXIF / XMP Application Data' },
  0xe2: { name: 'APP2', desc: 'ICC Color Profile / FlashPix' },
  0xeb: { name: 'APP11', desc: 'JUMBF / C2PA Content Credentials' },
  0xec: { name: 'APP12', desc: 'PictureInfo / Ducky Metadata' },
  0xed: { name: 'APP13', desc: 'Photoshop IRB / IPTC-IIM Metadata' },
  0xee: { name: 'APP14', desc: 'Adobe Color Transform' },
  0xfe: { name: 'COM', desc: 'JPEG Comment' },
};

export interface ParsedJpegResult {
  width: number;
  height: number;
  bitDepth: number;
  colorType: string;
  segments: JpegSegmentInfo[];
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

export function parseJpeg(bytes: Uint8Array): ParsedJpegResult {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const segments: JpegSegmentInfo[] = [];
  const entries: MetadataEntry[] = [];
  const aiParams: AiParamSummary[] = [];
  const c2paClaims: C2paClaimInfo[] = [];
  const softwareList: string[] = [];

  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 'YCbCr (3 components)';
  let gps: GpsCoordinates | undefined;
  let orientation: number | undefined;
  let xmpRawXml: string | undefined;
  let iccProfileName: string | undefined;
  let metadataByteEstimate = 0;
  const iccParts: Uint8Array[] = [];
  const c2paParts: Uint8Array[] = [];

  let offset = 0;
  let index = 0;

  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    // skip fill bytes 0xFF
    while (offset + 1 < bytes.length && bytes[offset + 1] === 0xff) {
      offset++;
    }
    if (offset + 1 >= bytes.length) break;

    const marker = bytes[offset + 1];
    const info = MARKER_NAMES[marker] ?? {
      name: marker >= 0xe0 && marker <= 0xef ? `APP${marker - 0xe0}` : `M_${toHex(marker, 2)}`,
      desc: 'JPEG Segment',
    };

    // Standalone markers (SOI, EOI, RST0..7)
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      segments.push({
        index: index++,
        markerHex: `0xFF${marker.toString(16).toUpperCase().padStart(2, '0')}`,
        markerName: info.name,
        length: 2,
        offset,
        description: info.desc,
        rawSegmentBytes: bytes.subarray(offset, offset + 2),
      });
      offset += 2;
      if (marker === 0xd9) break;
      continue;
    }

    if (offset + 4 > bytes.length) break;
    const segLen = view.getUint16(offset + 2, false);
    const dataStart = offset + 4;
    const segEnd = Math.min(bytes.length, offset + 2 + segLen);
    const data = bytes.subarray(dataStart, segEnd);
    const rawSegmentBytes = bytes.subarray(offset, segEnd);

    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (data.length >= 6) {
        bitDepth = data[0];
        height = (data[1] << 8) | data[2];
        width = (data[3] << 8) | data[4];
        const comps = data[5];
        colorType = comps === 1 ? 'Grayscale' : comps === 4 ? 'CMYK / YCCK' : 'YCbCr (RGB)';
      }
    }

    // Track metadata segments
    const isMetadataSeg =
      (marker >= 0xe1 && marker <= 0xef && marker !== 0xee) || marker === 0xfe;
    if (isMetadataSeg) {
      metadataByteEstimate += rawSegmentBytes.length;
    }

    if (marker === 0xe1) {
      const prefix6 = decodeLatin1(data.subarray(0, Math.min(6, data.length)));
      const prefix29 = decodeLatin1(data.subarray(0, Math.min(29, data.length)));

      if (prefix6 === 'Exif\0\0') {
        const parsedExif = parseTiffExif(data, `JPEG APP1 #${index}`);
        entries.push(...parsedExif.entries);
        softwareList.push(...parsedExif.softwareList);
        if (parsedExif.orientation !== undefined) orientation = parsedExif.orientation;
        if (parsedExif.gps && !gps) gps = parsedExif.gps;

        // Check UserComment for AI parameters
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
      } else if (prefix29.startsWith('http://ns.adobe.com/xap/1.0/\0')) {
        const xml = decodeUtf8(data.subarray(29));
        xmpRawXml = xml;
        const parsedXmp = parseXmpXml(xml, `JPEG APP1 XMP #${index}`);
        entries.push(...parsedXmp.entries);
        softwareList.push(...parsedXmp.softwareList);
      }
    } else if (marker === 0xe2) {
      const prefix12 = decodeLatin1(data.subarray(0, Math.min(12, data.length)));
      if (prefix12 === 'ICC_PROFILE\0' && data.length > 14) {
        iccParts.push(data.subarray(14));
        if (!iccProfileName) {
          iccProfileName = 'Embedded ICC Color Profile';
          entries.push({
            id: `jpeg-icc-${index}`,
            category: 'icc',
            group: 'Color Profile (ICC)',
            key: 'ICC_PROFILE (APP2)',
            value: `ICC Color Profile chunk (${data.length - 14} bytes)`,
            risk: 'info',
            removable: true,
            byteSize: rawSegmentBytes.length,
            sourceContainer: 'JPEG APP2',
          });
        }
      }
    } else if (marker === 0xeb) {
      // APP11 JUMBF / C2PA
      const asciiPrefix = decodeLatin1(data.subarray(0, Math.min(16, data.length)));
      if (asciiPrefix.includes('JP') || asciiPrefix.includes('jumb') || asciiPrefix.includes('c2pa')) {
        c2paParts.push(data);
      }
    } else if (marker === 0xed) {
      const iptcEntries = parseIptcApp13(data, `JPEG APP13 #${index}`);
      entries.push(...iptcEntries);
    } else if (marker === 0xfe) {
      const comment = decodeUtf8(data).replace(/\0+$/g, '').trim();
      if (comment) {
        const parsedAi = parseAiGenerationText('comment', comment);
        if (parsedAi) aiParams.push(parsedAi);
        if (/gd-jpeg|imagemagick|lavc|pillow|mozjpeg|adobe/i.test(comment)) {
          softwareList.push(comment);
        }
        entries.push({
          id: `jpeg-com-${index}`,
          category: parsedAi ? 'ai_params' : 'comment',
          group: parsedAi ? 'AI Generation Parameters' : 'JPEG Comments',
          key: 'COM (JPEG Comment)',
          value: comment,
          risk: parsedAi ? 'high' : 'medium',
          removable: true,
          byteSize: rawSegmentBytes.length,
          sourceContainer: `JPEG COM #${index}`,
        });
      }
    }

    segments.push({
      index: index++,
      markerHex: `0xFF${marker.toString(16).toUpperCase().padStart(2, '0')}`,
      markerName: info.name,
      length: segLen,
      offset,
      description: info.desc,
      rawSegmentBytes,
    });

    if (marker === 0xda) {
      // Entropy-coded data follows SOS until EOI
      break;
    }

    offset = segEnd;
  }

  if (c2paParts.length > 0) {
    const totalLen = c2paParts.reduce((a, b) => a + b.length, 0);
    const merged = new Uint8Array(totalLen);
    let pos = 0;
    for (const part of c2paParts) {
      merged.set(part, pos);
      pos += part.length;
    }
    const claim = parseC2paJumbf(merged, 'JPEG APP11 (JUMBF)');
    c2paClaims.push(claim);
    entries.push({
      id: 'jpeg-c2pa-merged',
      category: 'c2pa',
      group: 'C2PA Content Credentials',
      key: 'APP11 JUMBF / C2PA Manifest',
      value:
        [
          claim.claimGenerator ? `Generator: ${claim.claimGenerator}` : null,
          claim.digitalSourceType ? `Source Type: ${claim.digitalSourceType}` : null,
          claim.actions.length ? `Actions: ${claim.actions.join(', ')}` : null,
        ]
          .filter(Boolean)
          .join(' · ') || `C2PA JUMBF Manifest (${totalLen} bytes)`,
      risk: 'medium',
      removable: true,
      byteSize: totalLen,
      sourceContainer: 'JPEG APP11',
    });
  }

  return {
    width,
    height,
    bitDepth,
    colorType,
    segments,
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
