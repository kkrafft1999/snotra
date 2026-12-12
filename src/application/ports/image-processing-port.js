/**
 * Image processing port (#1478): cut a part out of an image and scale it,
 * without the core knowing how.
 *
 * The adapter in main uses Electron's `nativeImage`, which reads and writes
 * PNG and JPEG and needs no further dependency. What to cut and how far to
 * scale is decided in the core (`view-image-tool.js`); the adapter only does
 * it. Errors come back as a result, not as an exception: an image the decoder
 * cannot read is information for the model, not a crash.
 */

/**
 * @typedef {Object} ImageRect
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 */

/**
 * @typedef {Object} ImageTransformRequest
 * @property {Buffer} bytes
 * @property {'image/png'|'image/jpeg'} mime   what the bytes are
 * @property {ImageRect|null} crop            in pixels of the original; null for all of it
 * @property {number} width                   the size to scale the (cropped) image to
 * @property {number} height
 * @property {'image/png'|'image/jpeg'} encode the format to write
 * @property {number} [jpegQuality]           1–100, for `encode: 'image/jpeg'`
 */

/**
 * @typedef {{ ok: true, bytes: Buffer, mime: string, width: number, height: number }
 *   | { ok: false, error: string }} ImageTransformResult
 */

/**
 * @typedef {Object} ImageProcessingPort
 * @property {(request: ImageTransformRequest) => Promise<ImageTransformResult>} transform
 */

module.exports = {};
