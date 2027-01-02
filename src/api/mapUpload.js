// Map image upload (muz0.5): ask the API for a presigned S3 POST, send the file
// straight to S3, and return the chapter's map_image write shape. The POST goes to
// the bucket, not through CloudFront, so it needs no bearer or body hash. The
// policy pins the content type and the 15MB cap. Display is same-origin
// (/maps/<key>, served by CloudFront), so the url is derived from the key.
import { request, asWrite } from './client.js'
import { modBase } from '../store/store.js'

export const MAP_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
export const MAP_IMAGE_MAX_BYTES = 15 * 1024 * 1024

// Natural pixel size, read before uploading so an undecodable file fails fast.
export async function imageSize(file) {
  const bmp = await createImageBitmap(file)
  const size = { width: bmp.width, height: bmp.height }
  bmp.close()
  return size
}

export function uploadMapImage(campaignId, chapterId, file, opts) {
  return asWrite(() => uploadTo(`${modBase(campaignId)}/chapters/${encodeURIComponent(chapterId)}/map-image/upload-url`, file, opts))
}

// qkv8e: a picture in the module's own text. A chapter's goes where its map does.
export function uploadModuleImage(campaignId, file, opts) {
  return asWrite(() => uploadTo(`${modBase(campaignId)}/settings/image/upload-url`, file, opts))
}

// muz0.7: an encounter's own room image, overriding its crop of the chapter map.
export function uploadEncounterImage(campaignId, encounterId, file, opts) {
  return asWrite(() => uploadTo(`${modBase(campaignId)}/encounters/${encodeURIComponent(encounterId)}/map-image/upload-url`, file, opts))
}

// evzz: a creature row's picture. Every player's browser loads it, so it's shrunk to
// 1024px on the long side first; redrawing it also drops the photo's location data.
const ROW_IMAGE_PX = 1024
export async function shrinkImage(file) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, ROW_IMAGE_PX / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bmp.width * k))
  canvas.height = Math.max(1, Math.round(bmp.height * k))
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  // A browser that can't write WebP answers PNG, which is fine too.
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/webp', 0.9))
  if (!blob) throw new Error('could not redraw')
  return blob
}

export function uploadMonsterImage(campaignId, encounterId, file, { shrink = shrinkImage, ...opts } = {}) {
  return asWrite(async () => {
    if (!MAP_IMAGE_TYPES.includes(file.type)) throw new Error("That file isn't an image we can use. Try a PNG, JPEG or WebP.")
    const small = await shrink(file).catch(() => {
      throw new Error("Couldn't read that image file.")
    })
    try {
      const { key, url } = await uploadTo(`${modBase(campaignId)}/encounters/${encodeURIComponent(encounterId)}/map-image/upload-url`, small, opts)
      return { key, url }
    } catch {
      throw new Error("Couldn't upload that image. Try again.")
    }
  })
}

// The server downloads the link and stores a copy; this page never loads it.
export async function monsterImageFromLink(campaignId, encounterId, link, { requestImpl = request } = {}) {
  try {
    return await requestImpl('POST', `${modBase(campaignId)}/encounters/${encodeURIComponent(encounterId)}/image-from-url`, { body: { url: link } })
  } catch (e) {
    throw new Error((e.status === 422 && e.body?.error) || "Couldn't get that link. Save the picture and choose the file instead.")
  }
}

async function uploadTo(path, file, { requestImpl = request, fetchImpl = fetch, measure = imageSize } = {}) {
  if (!MAP_IMAGE_TYPES.includes(file.type)) throw new Error('Map image must be a PNG, JPEG or WebP file.')
  if (file.size > MAP_IMAGE_MAX_BYTES) throw new Error('Map image must be 15 MB or smaller.')
  const { width, height } = await measure(file).catch(() => {
    throw new Error('Could not read that image file.')
  })
  const { key, url, fields } = await requestImpl('POST', path, { body: { content_type: file.type } })
  const form = new FormData()
  for (const [k, v] of Object.entries(fields)) form.append(k, v)
  form.append('file', file) // S3 requires the file to be the last field
  const res = await fetchImpl(url, { method: 'POST', body: form }).catch(() => {
    throw new Error('Map image upload failed (network error).') // fetch's own "Failed to fetch" says nothing
  })
  if (!res.ok) throw new Error(`Map image upload failed (${res.status}).`)
  return { key, url: `/${key}`, width, height, rotation: 0, scale: 1 }
}
