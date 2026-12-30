const assert = require('node:assert/strict');
const { test, beforeEach } = require('node:test');
const { Writable } = require('node:stream');
const { uploader } = require('cloudinary').v2;
const { uploadImages, deleteImages, recoverImagesAfterWriteError } = require('../cloudinary');
const Spot = require('../models/spot');
const { updateSpot } = require('../controllers/spots');

const devFolder = 'fishspot-dev';
const prodFolder = 'fishspot-production';
const file = { buffer: Buffer.from('image for the mock') };
const deliveryUrl = 'https://res.cloudinary.com/example/image/upload/fixture.webp';

function setEnvironment(t, nodeEnv, folder) {
  const previous = { NODE_ENV: process.env.NODE_ENV, CLOUDINARY_ASSET_FOLDER: process.env.CLOUDINARY_ASSET_FOLDER };
  process.env.NODE_ENV = nodeEnv;
  if (folder === undefined) delete process.env.CLOUDINARY_ASSET_FOLDER;
  else process.env.CLOUDINARY_ASSET_FOLDER = folder;
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

function mockCloudinary(t, uploadResponse = () => ({})) {
  const uploads = [];
  const deleted = [];
  t.mock.method(uploader, 'upload_stream', (options, callback) => {
    uploads.push(options);
    return new Writable({
      write(_body, _encoding, done) { done(); },
      final(done) {
        const outcome = uploadResponse(options, uploads.length);
        if (outcome instanceof Error) callback(outcome);
        else callback(null, {
          public_id: options.public_id, asset_folder: options.asset_folder,
          format: 'webp', secure_url: deliveryUrl, ...outcome
        });
        done();
      }
    });
  });
  t.mock.method(uploader, 'destroy', async (id, options) => {
    deleted.push({ id, options });
    return { result: 'ok' };
  });
  return { uploads, deleted };
}

beforeEach(t => t.mock.method(console, 'error', () => {}));

test('uploads and deletes in the correct folder in each environment', async t => {
  for (const [mode, setting, folder] of [
    ['development', prodFolder, devFolder], ['production', prodFolder, prodFolder]
  ]) {
    await t.test(mode, async t => {
      setEnvironment(t, mode, setting);
      const { uploads, deleted } = mockCloudinary(t);
      const [image] = await uploadImages([file]);
      assert.equal(uploads[0].asset_folder, folder);
      assert.equal(uploads[0].public_id, image.filename);
      assert.ok(image.filename.startsWith(folder + '/'));
      assert.equal(uploads[0].overwrite, false);
      assert.equal(await deleteImages([image]), true);
      assert.deepEqual(deleted, [{ id: image.filename, options: {
        invalidate: true, resource_type: 'image', type: 'upload', timeout: 15000
      } }]);
    });
  }
});

test('invalid production folder refuses upload and delete without an SDK call', async t => {
  const { uploads, deleted } = mockCloudinary(t);
  for (const folder of [undefined, '', devFolder, 'other', prodFolder + '/subfolder', ' ' + prodFolder]) {
    await t.test(String(folder), async t => {
      setEnvironment(t, 'production', folder);
      await assert.rejects(uploadImages([file]), /CLOUDINARY_ASSET_FOLDER/);
      assert.equal(await deleteImages([{ filename: prodFolder + '/fixture' }]), false);
      assert.deepEqual(await uploadImages([]), []);
      assert.equal(await deleteImages([]), true);
    });
  }
  assert.deepEqual(uploads, []);
  assert.deepEqual(deleted, []);
});

test('refuses foreign, legacy and malformed IDs while deleting an eligible image', async t => {
  for (const [mode, current, other] of [
    ['development', devFolder, prodFolder], ['production', prodFolder, devFolder]
  ]) {
    await t.test(mode, async t => {
      setEnvironment(t, mode, prodFolder);
      const { deleted } = mockCloudinary(t);
      const filenames = [other + '/fixture', current + '-archive/fixture', 'fishSpot/legacy', current + '/',
        current + '/../fixture', current + '/a/subfolder', undefined, current + '/fixture'];
      assert.equal(await deleteImages(filenames.map(filename => ({ filename }))), false);
      assert.deepEqual(deleted.map(asset => asset.id), [current + '/fixture']);
    });
  }
});

test('rolls back confirmed uploads only and preserves assets after uncertain DB writes', async t => {
  setEnvironment(t, 'production', prodFolder);
  const { uploads, deleted } = mockCloudinary(t, (_options, index) =>
    index === 2 ? { asset_folder: devFolder } : {});
  await assert.rejects(uploadImages([file, file]), /unexpected image/);
  assert.deepEqual(deleted.map(asset => asset.id), [uploads[0].public_id]);

  const newImages = await uploadImages([file]);
  await recoverImagesAfterWriteError(new Error('lost acknowledgement'), 'test-spot', newImages);
  assert.equal(deleted.length, 1);
  await recoverImagesAfterWriteError({ name: 'ValidationError' }, 'test-spot', newImages);
  assert.equal(deleted[1].id, newImages[0].filename);

  const refusedUpload = new Error('upload rejected');
  refusedUpload.http_code = 400;
  const failure = mockCloudinary(t, (_options, index) => index === 2 ? refusedUpload : {});
  await assert.rejects(uploadImages([file, file]), /upload rejected/);
  assert.deepEqual(failure.deleted.map(asset => asset.id), [failure.uploads[0].public_id]);
});

test('replacement deletes the previous image only after the DB update succeeds', async t => {
  setEnvironment(t, 'production', prodFolder);
  for (const matchedCount of [1, 0]) {
    await t.test('matchedCount ' + matchedCount, async t => {
      const { uploads, deleted } = mockCloudinary(t);
      const previous = { filename: prodFolder + '/previous', url: deliveryUrl };
      const retained = { filename: prodFolder + '/retained', url: deliveryUrl };
      const req = {
        spot: { _id: 'spot', __v: 1, images: [previous, retained] }, user: { _id: 'owner' },
        files: [file], body: { spot: { latitude: 35, longitude: 140 }, deleteImages: [previous.filename] },
        flash: t.mock.fn()
      };
      const res = {
        req: { method: 'PUT' }, redirect: t.mock.fn(), status: t.mock.fn(() => res),
        set: t.mock.fn(() => res), send: t.mock.fn(),
        render: t.mock.fn((_view, _data, done) => done(null, '<html>fixture</html>'))
      };
      const write = t.mock.method(Spot, 'updateOne', async () => {
        assert.deepEqual(deleted, []);
        return { matchedCount };
      });
      await updateSpot(req, res);
      const newId = uploads[0].public_id;
      assert.deepEqual(write.mock.calls[0].arguments[1].$set.images.map(image => image.filename),
        [retained.filename, newId]);
      assert.deepEqual(deleted.map(asset => asset.id), [matchedCount ? previous.filename : newId]);
      if (matchedCount) assert.deepEqual(res.redirect.mock.calls[0].arguments, ['/spots/spot']);
      else {
        assert.deepEqual(res.status.mock.calls[0].arguments, [409]);
        const [view, data] = res.render.mock.calls[0].arguments;
        assert.equal(view, 'error');
        assert.equal(data.message, 'スポットが変更されました。編集画面を開き直してください。');
      }
    });
  }
});
