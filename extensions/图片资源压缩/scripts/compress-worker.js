/**
 * 独立 Node 进程压缩脚本（在系统 Node 中运行 sharp，避开 Electron 不兼容问题）
 * 用法: node compress-worker.js "<json配置>"
 */
const Path = require('path');
const Fs = require('fs');

const EXT_ROOT = Path.join(__dirname, '..');
const { isJpegExt } = require(Path.join(EXT_ROOT, 'dist', 'image-formats'));

async function compress(config) {
  const sharp = require(Path.join(EXT_ROOT, 'node_modules', 'sharp'));

  const {
    inputPath,
    outputPath,
    ext,
    jpegQuality = 80,
    pngCompression = 9,
    webpQuality = 80,
    maxWidth = 0,
    maxHeight = 0
  } = config;

  let pipeline = sharp(inputPath);
  const metadata = await pipeline.metadata();

  if (maxWidth > 0 || maxHeight > 0) {
    pipeline = pipeline.resize({
      width: maxWidth > 0 ? maxWidth : undefined,
      height: maxHeight > 0 ? maxHeight : undefined,
      fit: 'inside',
      withoutEnlargement: true
    });
  }

  const lowerExt = (ext || Path.extname(inputPath)).toLowerCase();

  if (isJpegExt(lowerExt)) {
    pipeline = pipeline.jpeg({ quality: jpegQuality, mozjpeg: true });
  } else if (lowerExt === '.png') {
    if (metadata.hasAlpha) {
      pipeline = pipeline.png({ compressionLevel: pngCompression, effort: 10 });
    } else {
      pipeline = pipeline.png({
        compressionLevel: pngCompression,
        palette: true,
        effort: 10
      });
    }
  } else if (lowerExt === '.webp') {
    pipeline = pipeline.webp({ quality: webpQuality, effort: 6 });
  } else {
    throw new Error('Unsupported format: ' + lowerExt);
  }

  const outputDir = Path.dirname(outputPath);
  Fs.mkdirSync(outputDir, { recursive: true });
  await pipeline.toFile(outputPath);
  return Fs.statSync(outputPath).size;
}

async function main() {
  const configArg = process.argv[2];
  if (!configArg) {
    throw new Error('Missing config argument');
  }

  const config = JSON.parse(configArg);
  const compressedSize = await compress(config);
  process.stdout.write(JSON.stringify({ success: true, compressedSize }));
}

main().catch(function (err) {
  process.stderr.write(err.message || String(err));
  process.exit(1);
});
