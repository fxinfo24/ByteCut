import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { resolveAssetPath, resolveVideoAsset, videoMimeType } from '../lib/youtube-assets.js'

function setup() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bytecut-assets-'))
  const assets = path.join(directory, 'assets')
  fs.mkdirSync(assets)
  const videoPath = path.join(assets, 'sample.mp4')
  fs.writeFileSync(videoPath, Buffer.from('video'))
  return { directory, assets, videoPath }
}

test('video assets must resolve under the assets root and use an allowed type', () => {
  const { directory, assets, videoPath } = setup()
  try {
    const resolved = resolveVideoAsset({ kind: 'video', file_path: videoPath }, assets)
    assert.equal(resolved.filePath, fs.realpathSync(videoPath))
    assert.equal(resolved.mimeType, 'video/mp4')
    assert.equal(resolved.size, 5)
    assert.throws(
      () => resolveVideoAsset({ kind: 'audio', file_path: videoPath }, assets),
      /project-owned video asset/
    )
    assert.throws(
      () => resolveVideoAsset({ kind: 'video', file_path: videoPath }, assets, 4),
      /upload limit/
    )
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('realpath confinement rejects external files and symlinks out of the assets root', (context) => {
  const { directory, assets } = setup()
  const outsidePath = path.join(directory, 'outside.mp4')
  fs.writeFileSync(outsidePath, 'private')
  try {
    assert.throws(
      () => resolveAssetPath(outsidePath, assets),
      /inside ByteCut/
    )
    const linkPath = path.join(assets, 'linked.mp4')
    try {
      fs.symlinkSync(outsidePath, linkPath)
    } catch (error) {
      if (error.code === 'EPERM') {
        context.skip('Symlink creation is not permitted in this environment.')
        return
      }
      throw error
    }
    assert.throws(
      () => resolveAssetPath(linkPath, assets),
      /inside ByteCut/
    )
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('video content types are restricted to the supported upload formats', () => {
  assert.equal(videoMimeType('video/mp4'), 'video/mp4')
  assert.equal(videoMimeType('application/octet-stream'), null)
})
