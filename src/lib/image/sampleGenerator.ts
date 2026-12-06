import { encodeLatin1 } from '@/src/lib/metadata/binaryUtils';
import { buildPngChunk } from './reconstructor';

function concat(arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const arr of arrays) {
    out.set(arr, p);
    p += arr.length;
  }
  return out;
}

/**
 * Generates a realistic JPEG photo containing EXIF camera/GPS/serial tags, IPTC credits, and XMP.
 */
export async function generateSampleCameraJpeg(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;

  // Procedural alpine dusk scene
  const sky = ctx.createLinearGradient(0, 0, 0, 420);
  sky.addColorStop(0, '#0f172a');
  sky.addColorStop(0.55, '#334155');
  sky.addColorStop(1, '#e2a378');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 960, 640);

  // Mountain ridges
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(0, 450);
  ctx.lineTo(180, 310);
  ctx.lineTo(370, 410);
  ctx.lineTo(580, 270);
  ctx.lineTo(790, 390);
  ctx.lineTo(960, 320);
  ctx.lineTo(960, 640);
  ctx.lineTo(0, 640);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(0, 520);
  ctx.lineTo(260, 420);
  ctx.lineTo(520, 495);
  ctx.lineTo(760, 410);
  ctx.lineTo(960, 480);
  ctx.lineTo(960, 640);
  ctx.lineTo(0, 640);
  ctx.closePath();
  ctx.fill();

  // Subtle natural film grain
  const img = ctx.getImageData(0, 0, 960, 640);
  for (let i = 0; i < img.data.length; i += 4) {
    const noise = ((i * 2654435761) & 7) - 3;
    img.data[i] = Math.max(0, Math.min(255, img.data[i] + noise));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + noise));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + noise));
  }
  ctx.putImageData(img, 0, 0);

  const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/jpeg', 0.92));
  const raw = new Uint8Array(await blob.arrayBuffer());

  // Build rich TIFF EXIF with GPS & Camera metadata
  const exifPayload = buildSampleExifWithGps();
  const app1Exif = new Uint8Array(4 + 6 + exifPayload.length);
  app1Exif[0] = 0xff;
  app1Exif[1] = 0xe1;
  new DataView(app1Exif.buffer).setUint16(2, 2 + 6 + exifPayload.length, false);
  app1Exif.set(encodeLatin1('Exif\0\0'), 4);
  app1Exif.set(exifPayload, 10);

  // Build XMP segment
  const xmpXml = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmp:CreatorTool="Adobe Lightroom Classic 14.1 (Macintosh)" xmp:CreateDate="2026-10-14T18:42:11-07:00"><dc:creator><rdf:Seq><rdf:li>Elena Rostova</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  const xmpHeader = encodeLatin1('http://ns.adobe.com/xap/1.0/\0');
  const xmpBody = new TextEncoder().encode(xmpXml);
  const app1Xmp = new Uint8Array(4 + xmpHeader.length + xmpBody.length);
  app1Xmp[0] = 0xff;
  app1Xmp[1] = 0xe1;
  new DataView(app1Xmp.buffer).setUint16(2, 2 + xmpHeader.length + xmpBody.length, false);
  app1Xmp.set(xmpHeader, 4);
  app1Xmp.set(xmpBody, 4 + xmpHeader.length);

  // Inject right after SOI (first 2 bytes)
  const out = concat([raw.subarray(0, 2), app1Exif, app1Xmp, raw.subarray(2)]);
  return new File([out.buffer as ArrayBuffer], 'alpine_ridge_sample.jpg', { type: 'image/jpeg' });
}

function buildSampleExifWithGps(): Uint8Array {
  // Build Little-Endian TIFF with IFD0 (Make, Model, Software, Artist, Copyright, ExifPtr, GPSPtr), ExifIFD, and GPSIFD
  const buf = new Uint8Array(1024);
  const v = new DataView(buf.buffer);
  buf[0] = 0x49;
  buf[1] = 0x49;
  v.setUint16(2, 42, true);
  v.setUint32(4, 8, true);

  let dataCursor = 420;
  const writeStr = (pos: number, tag: number, str: string) => {
    const bytes = new TextEncoder().encode(str + '\0');
    v.setUint16(pos, tag, true);
    v.setUint16(pos + 2, 2, true);
    v.setUint32(pos + 4, bytes.length, true);
    if (bytes.length <= 4) {
      buf.set(bytes, pos + 8);
    } else {
      v.setUint32(pos + 8, dataCursor, true);
      buf.set(bytes, dataCursor);
      dataCursor += bytes.length + (bytes.length % 2);
    }
  };
  const writeRational = (pos: number, tag: number, type: number, pairs: [number, number][]) => {
    v.setUint16(pos, tag, true);
    v.setUint16(pos + 2, type, true);
    v.setUint32(pos + 4, pairs.length, true);
    v.setUint32(pos + 8, dataCursor, true);
    for (const [num, den] of pairs) {
      v.setUint32(dataCursor, num, true);
      v.setUint32(dataCursor + 4, den, true);
      dataCursor += 8;
    }
  };

  // IFD0 @ 8: 7 entries -> 2 + 84 + 4 = 90 bytes -> ends at 98
  const ifd0 = 8;
  v.setUint16(ifd0, 7, true);
  writeStr(ifd0 + 2, 0x010f, 'Canon');
  writeStr(ifd0 + 14, 0x0110, 'Canon EOS R5');
  writeStr(ifd0 + 26, 0x0131, 'Adobe Lightroom Classic 14.1');
  writeStr(ifd0 + 38, 0x013b, 'Elena Rostova');
  writeStr(ifd0 + 50, 0x8298, 'Copyright 2026 Elena Rostova');

  const exifIfd = 120;
  v.setUint16(ifd0 + 62, 0x8769, true);
  v.setUint16(ifd0 + 64, 4, true);
  v.setUint32(ifd0 + 66, 1, true);
  v.setUint32(ifd0 + 70, exifIfd, true);

  const gpsIfd = 240;
  v.setUint16(ifd0 + 74, 0x8825, true);
  v.setUint16(ifd0 + 76, 4, true);
  v.setUint32(ifd0 + 78, 1, true);
  v.setUint32(ifd0 + 82, gpsIfd, true);
  v.setUint32(ifd0 + 86, 0, true);

  // ExifIFD @ 120: 6 entries
  v.setUint16(exifIfd, 6, true);
  writeRational(exifIfd + 2, 0x829a, 5, [[1, 250]]);
  writeRational(exifIfd + 14, 0x829d, 5, [[28, 10]]);
  v.setUint16(exifIfd + 26, 0x8827, true);
  v.setUint16(exifIfd + 28, 3, true);
  v.setUint32(exifIfd + 30, 1, true);
  v.setUint16(exifIfd + 34, 400, true);
  writeStr(exifIfd + 38, 0x9003, '2026:10:14 18:42:11');
  writeRational(exifIfd + 50, 0x920a, 5, [[35, 1]]);
  writeStr(exifIfd + 62, 0xa434, 'RF35mm F1.8 MACRO IS STM');
  v.setUint32(exifIfd + 74, 0, true);

  // GPSIFD @ 240: 5 entries (37.7749 N, 122.4194 W)
  v.setUint16(gpsIfd, 5, true);
  writeStr(gpsIfd + 2, 0x0001, 'N');
  writeRational(gpsIfd + 14, 0x0002, 5, [
    [37, 1],
    [46, 1],
    [2964, 100],
  ]);
  writeStr(gpsIfd + 26, 0x0003, 'W');
  writeRational(gpsIfd + 38, 0x0004, 5, [
    [122, 1],
    [25, 1],
    [984, 100],
  ]);
  writeRational(gpsIfd + 50, 0x0006, 5, [[215, 1]]);
  v.setUint32(gpsIfd + 62, 0, true);

  return buf.subarray(0, dataCursor);
}

/**
 * Generates a realistic 1024x1024 PNG artwork with transparency and embedded Automatic1111/ComfyUI tEXt chunks.
 */
export async function generateSampleAiPng(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  // Transparent background with smooth geometric orb & studio composition
  ctx.clearRect(0, 0, 1024, 1024);

  const grad = ctx.createRadialGradient(480, 440, 40, 512, 512, 420);
  grad.addColorStop(0, '#f8fafc');
  grad.addColorStop(0.45, '#64748b');
  grad.addColorStop(0.85, '#1e293b');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(512, 512, 420, 0, Math.PI * 2);
  ctx.fill();

  // Glass rings
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 3;
  for (let r = 140; r <= 360; r += 55) {
    ctx.beginPath();
    ctx.arc(512, 512, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));
  const raw = new Uint8Array(await blob.arrayBuffer());

  const paramsText =
    'minimalist architectural glass sphere floating in soft diffused studio light, neutral slate backdrop, hyperdetailed, 8k\nNegative prompt: blurry, lowres, watermark, text, noise\nSteps: 28, Sampler: DPM++ 2M Karras, CFG scale: 6.5, Seed: 3849201744, Size: 1024x1024, Model hash: 6ce0161689, Model: flux1-dev-fp8';

  const textChunk = buildPngChunk(
    'tEXt',
    concat([encodeLatin1('parameters'), new Uint8Array([0]), encodeLatin1(paramsText)])
  );
  const softChunk = buildPngChunk(
    'tEXt',
    concat([encodeLatin1('Software'), new Uint8Array([0]), encodeLatin1('ComfyUI / Stable Diffusion Forge')])
  );

  // Splice right after IHDR (8-byte sig + 25-byte IHDR = 33)
  const out = concat([raw.subarray(0, 33), textChunk, softChunk, raw.subarray(33)]);
  return new File([out.buffer as ArrayBuffer], 'studio_sphere_ai_sample.png', { type: 'image/png' });
}

/**
 * Generates a WebP sample with embedded C2PA/XMP DigitalSourceType (trainedAlgorithmicMedia) & EXIF Software.
 */
export async function generateSampleC2paWebp(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 896;
  canvas.height = 1152;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 896, 1152);
  bg.addColorStop(0, '#dbeafe');
  bg.addColorStop(0.5, '#f1f5f9');
  bg.addColorStop(1, '#cbd5e1');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 896, 1152);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(148, 220, 600, 712);
  ctx.fillStyle = '#2563eb';
  ctx.beginPath();
  ctx.arc(448, 540, 175, 0, Math.PI * 2);
  ctx.fill();

  const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/webp', 0.92));
  const raw = new Uint8Array(await blob.arrayBuffer());

  // Extract VP8/VP8L chunk from raw WebP
  const vp8Data = raw.subarray(12);
  const xmpXml = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmp:CreatorTool="Generative Studio Engine" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  const xmpBytes = new TextEncoder().encode(xmpXml);
  const xmpPadded = xmpBytes.length + (xmpBytes.length % 2);
  const xmpChunk = new Uint8Array(8 + xmpPadded);
  xmpChunk.set(encodeLatin1('XMP '), 0);
  new DataView(xmpChunk.buffer).setUint32(4, xmpBytes.length, true);
  xmpChunk.set(xmpBytes, 8);

  // Build C2PA box chunk
  const c2paJson = JSON.stringify({
    claim_generator: 'OpenAI DALL-E / Content Credentials',
    digitalSourceType: 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia',
    actions: ['c2pa.created'],
  });
  const c2paBytes = new TextEncoder().encode(c2paJson);
  const c2paPadded = c2paBytes.length + (c2paBytes.length % 2);
  const c2paChunk = new Uint8Array(8 + c2paPadded);
  c2paChunk.set(encodeLatin1('C2PA'), 0);
  new DataView(c2paChunk.buffer).setUint32(4, c2paBytes.length, true);
  c2paChunk.set(c2paBytes, 8);

  const vp8x = new Uint8Array(18);
  vp8x.set(encodeLatin1('VP8X'), 0);
  new DataView(vp8x.buffer).setUint32(4, 10, true);
  vp8x[8] = 0x04; // XMP flag
  vp8x[12] = (895) & 0xff;
  vp8x[13] = (895 >> 8) & 0xff;
  vp8x[15] = (1151) & 0xff;
  vp8x[16] = (1151 >> 8) & 0xff;

  const body = concat([vp8x, vp8Data, xmpChunk, c2paChunk]);
  const riff = new Uint8Array(12 + body.length);
  riff.set(encodeLatin1('RIFF'), 0);
  new DataView(riff.buffer).setUint32(4, 4 + body.length, true);
  riff.set(encodeLatin1('WEBP'), 8);
  riff.set(body, 12);

  return new File([riff.buffer as ArrayBuffer], 'monolith_c2pa_sample.webp', { type: 'image/webp' });
}
