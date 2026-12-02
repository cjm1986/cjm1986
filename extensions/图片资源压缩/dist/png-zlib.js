const Zlib = require('zlib');
const Fs = require('fs');

/** PNG 签名 */
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);

/** CRC32 查找表 */
const CRC_TABLE = (function () {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/**
 * 计算 PNG 块 CRC32
 * @param {Buffer} type 4字节类型
 * @param {Buffer} data 块数据
 */
function crc32(type, data) {
  let crc = 0xFFFFFFFF;
  const update = function (buf) {
    for (let i = 0; i < buf.length; i++) {
      crc = CRC_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
    }
  };
  update(type);
  if (data && data.length) {
    update(data);
  }
  return Buffer.from([(crc ^ 0xFFFFFFFF) >>> 24, (crc ^ 0xFFFFFFFF) >>> 16 & 0xFF, (crc ^ 0xFFFFFFFF) >>> 8 & 0xFF, (crc ^ 0xFFFFFFFF) & 0xFF]);
}

/**
 * 可安全移除的 PNG 辅助块（减小体积，不影响显示）
 */
const STRIP_CHUNK_TYPES = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);

/**
 * 构建 PNG 块 Buffer
 */
function buildChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = crc32(typeBuf, data);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * 使用 zlib 重压缩 PNG（仅 Node 内置模块）
 * @param {string} inputPath
 * @param {string} outputPath
 * @param {number} level zlib 压缩级别 1~9
 */
function compressPngFile(inputPath, outputPath, level) {
  const input = Fs.readFileSync(inputPath);
  if (input.length < 8 || !input.slice(0, 8).equals(PNG_SIG)) {
    throw new Error('不是有效的 PNG 文件');
  }

  const zlibLevel = Math.max(1, Math.min(9, level || 9));
  const outParts = [PNG_SIG];
  let pos = 8;
  let idatParts = [];

  function flushIdat() {
    if (idatParts.length === 0) {
      return;
    }
    const combined = Buffer.concat(idatParts);
    const raw = Zlib.inflateSync(combined);
    const recompressed = Zlib.deflateSync(raw, { level: zlibLevel });
    outParts.push(buildChunk('IDAT', recompressed));
    idatParts = [];
  }

  while (pos + 12 <= input.length) {
    const chunkLen = input.readUInt32BE(pos);
    const chunkType = input.toString('ascii', pos + 4, pos + 8);
    const chunkData = input.slice(pos + 8, pos + 8 + chunkLen);
    pos += 12 + chunkLen;

    if (chunkType === 'IDAT') {
      idatParts.push(chunkData);
      continue;
    }

    flushIdat();

    if (STRIP_CHUNK_TYPES.has(chunkType)) {
      continue;
    }

    outParts.push(buildChunk(chunkType, chunkData));

    if (chunkType === 'IEND') {
      break;
    }
  }

  flushIdat();

  const parentDir = require('path').dirname(outputPath);
  Fs.mkdirSync(parentDir, { recursive: true });
  Fs.writeFileSync(outputPath, Buffer.concat(outParts));
}

module.exports = { compressPngFile };
