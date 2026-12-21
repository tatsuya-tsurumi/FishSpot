const { randomUUID } = require('node:crypto');
const cloudinary = require('cloudinary').v2;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_KEY,
  api_secret: process.env.CLOUDINARY_SECRET
});

async function deleteImages(images) {
  const results = await Promise.allSettled(images.map(async ({ filename }) => {
    const { result } = await cloudinary.uploader.destroy(filename, { invalidate: true });
    if (result !== 'ok' && result !== 'not found') {
      throw new Error('Cloudinary did not confirm deletion');
    }
  }));

  const failures = images.filter((_, index) => results[index].status === 'rejected');
  if (failures.length) {
    console.error('Cloudinary image deletion needs attention:', failures.map(({ filename }) => filename));
  }
  return failures.length === 0;
}

async function uploadImages(files) {
  if (!files.length) return [];

  const assetFolder = process.env.CLOUDINARY_ASSET_FOLDER ||
    (process.env.NODE_ENV === 'production' ? '' : 'fishspot-dev');
  if (!assetFolder) throw new Error('CLOUDINARY_ASSET_FOLDER is required for image uploads');

  const attemptedImages = [];
  try {
    for (const file of files) {
      const publicId = `${assetFolder}/${randomUUID()}`;
      const image = { filename: publicId };
      attemptedImages.push(image);
      image.url = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({
          asset_folder: assetFolder,
          public_id: publicId,
          resource_type: 'image',
          overwrite: false
        }, (error, result) => {
          if (error) return reject(error);
          if (result?.public_id !== publicId || !result.secure_url) {
            return reject(new Error('Cloudinary returned an unexpected image'));
          }
          resolve(result.secure_url);
        });
        stream.on('error', reject);
        stream.end(file.buffer);
      });
    }
    return attemptedImages;
  } catch (error) {
    await deleteImages(attemptedImages);
    throw error;
  }
}

module.exports = { uploadImages, deleteImages };
