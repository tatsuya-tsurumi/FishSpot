const sharp = require('sharp');

const maxImages = 3;
const maxImagePixels = 13000000;
const maxImageSide = 1600;
const jpegSignature = Buffer.from([0xff, 0xd8, 0xff]);
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isAnimatedPng(buffer) {
  // APNG declares its animation before the first IDAT chunk.
  for (let offset = pngSignature.length; offset + 12 <= buffer.length;) {
    const chunk = buffer.toString('ascii', offset + 4, offset + 8);
    if (chunk === 'acTL') return true;
    if (chunk === 'IDAT') return false;
    offset += buffer.readUInt32BE(offset) + 12;
  }
  return false;
}

async function prepareSpotImage(buffer) {
  const isJpeg = buffer.subarray(0, jpegSignature.length).equals(jpegSignature);
  const isPng = buffer.subarray(0, pngSignature.length).equals(pngSignature);
  if ((!isJpeg && !isPng) || (isPng && isAnimatedPng(buffer))) {
    throw new Error('Expected a still JPEG or PNG');
  }

  const image = sharp(buffer, { limitInputPixels: maxImagePixels, failOn: 'warning', sequentialRead: true });
  const { format, pages } = await image.metadata();
  if (format !== (isJpeg ? 'jpeg' : 'png') || (pages ?? 1) !== 1) {
    throw new Error('Expected a still JPEG or PNG');
  }
  // Sharp strips metadata by default. Apply EXIF orientation before encoding.
  return image.autoOrient()
    .resize(maxImageSide, maxImageSide, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
}

module.exports = { maxImages, prepareSpotImage };
