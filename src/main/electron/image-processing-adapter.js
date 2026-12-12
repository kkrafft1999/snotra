'use strict';

/**
 * The image processing port (#1478) over Electron's `nativeImage`: cut a part
 * out of a PNG or JPEG, scale it, write PNG or JPEG. No further dependency —
 * Chromium's decoders are already in the app.
 *
 * `nativeImage` is passed in rather than required, so that the composition
 * decides and a test can hand over a stand-in.
 */

/**
 * @param {{ nativeImage: Pick<typeof import('electron').nativeImage, 'createFromBuffer'> | null | undefined }} deps
 * @returns {import('../../application/ports/image-processing-port').ImageProcessingPort | null}
 */
function createImageProcessingAdapter({ nativeImage }) {
  if (!nativeImage || typeof nativeImage.createFromBuffer !== 'function') return null;
  return {
    async transform({ bytes, crop, width, height, encode, jpegQuality = 90 }) {
      try {
        let image = nativeImage.createFromBuffer(bytes);
        if (image.isEmpty()) return { ok: false, error: 'The image could not be decoded.' };
        if (crop) image = image.crop(crop);
        const current = image.getSize();
        if (current.width !== width || current.height !== height) {
          image = image.resize({ width, height, quality: 'best' });
        }
        if (image.isEmpty()) return { ok: false, error: 'The image could not be processed.' };
        const out = encode === 'image/jpeg' ? image.toJPEG(Math.max(1, Math.min(100, Math.round(jpegQuality)))) : image.toPNG();
        const size = image.getSize();
        return { ok: true, bytes: out, mime: encode, width: size.width, height: size.height };
      } catch (err) {
        return { ok: false, error: `The image could not be processed: ${err?.message || err}` };
      }
    },
  };
}

module.exports = { createImageProcessingAdapter };
