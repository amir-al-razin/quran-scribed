/**
 * Pure Node.js WOFF2 + OpenType `cmap` reader (zero npm dependencies).
 * Uses Node's built-in zlib.brotliDecompressSync to decompress the WOFF2 table stream
 * and extracts all mapped Unicode code points from cmap format 4 and format 12 subtables.
 */
import zlib from 'node:zlib';

const KNOWN_TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm',
  'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern',
  'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC',
  'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar',
  'bdat', 'bloc', 'bsln', 'cvar', 'cvt ', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty',
  'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat',
  'Gloc', 'Feat', 'Sill',
];

function readUIntBase128(buf, state) {
  let accum = 0;
  for (let i = 0; i < 5; i++) {
    const byte = buf[state.off++];
    if (i === 0 && byte === 0x80) throw new Error('Invalid UIntBase128 leading 0x80');
    if (accum & 0xfe000000) throw new Error('UIntBase128 overflow');
    accum = (accum << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) return accum >>> 0;
  }
  throw new Error('UIntBase128 exceeds 5 bytes');
}

function parseCmapSubtables(cmapBuf) {
  const version = cmapBuf.readUInt16BE(0);
  if (version !== 0) throw new Error(`Unexpected cmap version: ${version}`);
  const numTables = cmapBuf.readUInt16BE(2);
  const codePoints = new Set();

  for (let i = 0; i < numTables; i++) {
    const recOff = 4 + i * 8;
    const platformId = cmapBuf.readUInt16BE(recOff);
    const encodingId = cmapBuf.readUInt16BE(recOff + 2);
    const subOff = cmapBuf.readUInt32BE(recOff + 4);
    const isUnicode =
      platformId === 0 ||
      (platformId === 3 && (encodingId === 1 || encodingId === 10));
    if (!isUnicode) continue;

    const format = cmapBuf.readUInt16BE(subOff);
    if (format === 4) {
      const segCount = cmapBuf.readUInt16BE(subOff + 6) / 2;
      const endCodesOff = subOff + 14;
      const startCodesOff = endCodesOff + segCount * 2 + 2;
      const idDeltaOff = startCodesOff + segCount * 2;
      const idRangeOffsetOff = idDeltaOff + segCount * 2;
      for (let s = 0; s < segCount; s++) {
        const endCode = cmapBuf.readUInt16BE(endCodesOff + s * 2);
        const startCode = cmapBuf.readUInt16BE(startCodesOff + s * 2);
        const idDelta = cmapBuf.readInt16BE(idDeltaOff + s * 2);
        const idRangeOffsetPos = idRangeOffsetOff + s * 2;
        const idRangeOffset = cmapBuf.readUInt16BE(idRangeOffsetPos);
        if (startCode === 0xffff && endCode === 0xffff) break;
        for (let cp = startCode; cp <= endCode; cp++) {
          let glyphId = 0;
          if (idRangeOffset === 0) {
            glyphId = (cp + idDelta) & 0xffff;
          } else {
            const gOff = idRangeOffsetPos + idRangeOffset + (cp - startCode) * 2;
            if (gOff + 2 <= cmapBuf.length) {
              glyphId = cmapBuf.readUInt16BE(gOff);
              if (glyphId !== 0) glyphId = (glyphId + idDelta) & 0xffff;
            }
          }
          if (glyphId !== 0) codePoints.add(cp);
        }
      }
    } else if (format === 12) {
      const numGroups = cmapBuf.readUInt32BE(subOff + 12);
      for (let g = 0; g < numGroups; g++) {
        const gOff = subOff + 16 + g * 12;
        const startCharCode = cmapBuf.readUInt32BE(gOff);
        const endCharCode = cmapBuf.readUInt32BE(gOff + 4);
        const startGlyphId = cmapBuf.readUInt32BE(gOff + 8);
        for (let cp = startCharCode; cp <= endCharCode; cp++) {
          const gid = startGlyphId + (cp - startCharCode);
          if (gid !== 0) codePoints.add(cp);
        }
      }
    }
  }
  return codePoints;
}

/**
 * Extracts the set of Unicode code points mapped to non-.notdef glyphs in a WOFF2 file.
 * @param {Buffer} buf
 * @returns {Set<number>}
 */
export function readWoff2CodePoints(buf) {
  if (buf.length < 48 || buf.subarray(0, 4).toString('ascii') !== 'wOF2') {
    throw new Error('Not a valid WOFF2 buffer');
  }
  const numTables = buf.readUInt16BE(12);
  const totalCompressedSize = buf.readUInt32BE(20);
  const state = { off: 48 };
  const tables = [];

  for (let i = 0; i < numTables; i++) {
    const flags = buf[state.off++];
    const tagIndex = flags & 0x3f;
    let tag;
    if (tagIndex === 0x3f) {
      tag = buf.subarray(state.off, state.off + 4).toString('ascii');
      state.off += 4;
    } else {
      tag = KNOWN_TAGS[tagIndex];
    }
    const transformVersion = (flags >>> 6) & 0x03;
    const origLength = readUIntBase128(buf, state);
    let transformLength = origLength;
    const isTransformed =
      tag === 'glyf' || tag === 'loca'
        ? transformVersion === 0
        : transformVersion !== 0;
    if (isTransformed) {
      transformLength = readUIntBase128(buf, state);
    }
    tables.push({ tag, origLength, transformLength });
  }

  const compressedData = buf.subarray(state.off, state.off + totalCompressedSize);
  const decompressed = zlib.brotliDecompressSync(compressedData);

  let streamOff = 0;
  for (const t of tables) {
    if (t.tag === 'cmap') {
      const cmapBuf = decompressed.subarray(streamOff, streamOff + t.transformLength);
      return parseCmapSubtables(cmapBuf);
    }
    streamOff += t.transformLength;
  }
  throw new Error('WOFF2 font has no cmap table');
}
