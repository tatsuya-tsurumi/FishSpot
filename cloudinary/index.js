const { randomUUID } = require('node:crypto');
const cloudinary = require('cloudinary').v2;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_KEY,
  api_secret: process.env.CLOUDINARY_SECRET
});

async function deleteImages(images, { logFailures = true } = {}) {
  let deleted = true;
  for (const { filename } of images) {
    try {
      const { result } = await cloudinary.uploader.destroy(filename, {
        invalidate: true, resource_type: 'image', type: 'upload', timeout: 15000
      });
      if (result === 'ok' || result === 'not found') continue;
    } catch {
      // Log only the asset identifier needed for operator reconciliation.
    }
    deleted = false;
    if (logFailures) console.error('Cloudinary image deletion needs attention:', filename);
  }
  return deleted;
}

async function uploadImages(files) {
  if (!files.length) return [];

  const isProduction = process.env.NODE_ENV === 'production';
  const assetFolder = isProduction ? process.env.CLOUDINARY_ASSET_FOLDER?.trim() : 'fishspot-dev';
  if (!assetFolder || (isProduction && assetFolder.split('/')[0] === 'fishspot-dev')) {
    throw new Error('A separate production asset folder is required for image uploads');
  }

  const uploaded = [];
  try {
    for (const file of files) {
      const publicId = `${assetFolder}/${randomUUID()}`;
      const result = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({
          asset_folder: assetFolder,
          public_id: publicId,
          resource_type: 'image',
          overwrite: false,
          timeout: 15000
        }, (error, result) => {
          if (error) return reject(error);
          resolve(result);
        });
        stream.on('error', reject);
        stream.end(file.buffer);
      }).catch(error => {
        if (!(error.http_code >= 400 && error.http_code < 500)) {
          console.error('Cloudinary upload outcome needs confirmation:', publicId);
        }
        throw error;
      });
      if (result?.public_id !== publicId || result.existing === true) {
        console.error('Cloudinary upload outcome needs confirmation:', publicId);
        throw new Error('Cloudinary returned an unexpected image');
      }

      uploaded.push({ filename: publicId, url: result.secure_url });
      if (result.asset_folder !== assetFolder || result.format !== 'webp' || !result.secure_url) {
        throw new Error('Cloudinary returned unexpected image properties');
      }
    }
    return uploaded;
  } catch (error) {
    await deleteImages(uploaded);
    throw error;
  }
}

async function recoverImagesAfterWriteError(error, spotId, images) {
  if (!images.length) return;
  const rejectedWrite = ['ValidationError', 'CastError'].includes(error.name) ||
    (error.name === 'MongoServerError' && [11000, 121].includes(error.code));
  if (rejectedWrite) {
    await deleteImages(images);
    return;
  }
  // A lost acknowledgement can leave the new images referenced in MongoDB.
  console.error('Check spot and Cloudinary assets after an uncertain DB write:',
    String(spotId), images.map(({ filename }) => filename));
}

module.exports = { uploadImages, deleteImages, recoverImagesAfterWriteError };
