import fs from 'node:fs'
import path from 'node:path'

const videoTypes = {
  '.m4v': 'video/x-m4v',
  '.mov': 'video/quicktime',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
}
const extensionsByVideoType = Object.fromEntries(
  Object.entries(videoTypes).map(([extension, mimeType]) => [mimeType, extension])
)

export const DEFAULT_MAX_VIDEO_UPLOAD_BYTES = 20 * 1024 * 1024 * 1024

export function resolveAssetPath(filePath, assetsDirectory) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) {
    throw Object.assign(new Error('Asset file path must be an absolute path.'), { status: 400 })
  }

  let root
  let resolved
  try {
    root = fs.realpathSync(assetsDirectory)
    resolved = fs.realpathSync(filePath)
  } catch {
    throw Object.assign(new Error('Asset file does not exist.'), { status: 404 })
  }
  const relative = path.relative(root, resolved)
  if (!relative || relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) {
    throw Object.assign(new Error("Asset file must be inside ByteCut's assets directory."), { status: 403 })
  }
  const stat = fs.statSync(resolved)
  if (!stat.isFile()) {
    throw Object.assign(new Error('Asset must be a regular file.'), { status: 400 })
  }
  return { path: resolved, stat }
}

export function resolveVideoAsset(asset, assetsDirectory, maxBytes = DEFAULT_MAX_VIDEO_UPLOAD_BYTES) {
  if (!asset || asset.kind !== 'video' || !asset.file_path) {
    throw Object.assign(new Error('A project-owned video asset is required.'), { status: 400 })
  }
  const { path: filePath, stat } = resolveAssetPath(asset.file_path, assetsDirectory)
  const mimeType = videoTypes[path.extname(filePath).toLowerCase()]
  if (!mimeType) {
    throw Object.assign(new Error('Video asset must use MP4, MOV, M4V, or WebM format.'), { status: 415 })
  }
  if (stat.size === 0) {
    throw Object.assign(new Error('Video asset is empty.'), { status: 400 })
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new Error('BYTECUT_YOUTUBE_MAX_UPLOAD_BYTES must be a positive safe integer.')
  }
  if (stat.size > maxBytes) {
    throw Object.assign(new Error(`Video asset exceeds the ${maxBytes}-byte upload limit.`), { status: 413 })
  }
  return { filePath, size: stat.size, mimeType }
}

export function videoMimeType(mimeType) {
  return Object.values(videoTypes).includes(mimeType) ? mimeType : null
}

export function videoExtension(mimeType) {
  return extensionsByVideoType[mimeType] || null
}
