import { handleUpload } from './handlers/upload.js'
import { handlePreview } from './handlers/preview.js'
import { handleOriginal } from './handlers/original.js'
import { handleDownload } from './handlers/download.js'
import { handleDelete } from './handlers/delete.js'
import { handleZip } from './handlers/zip.js'
import { handleWatermarkUpload, handleWatermarkServe, handleLogoServe } from './handlers/watermark.js'
import { handleAvatarServe } from './handlers/avatar.js'
import { handleMicrositeHeroServe } from './handlers/micrositeHero.js'
import { handlePdfUpload } from './handlers/upload-pdf.js'
import { handleContractPdf } from './handlers/contract-pdf.js'
import { handleZipJobs, handleZipJobStatus, handleZipJobDownload, handleZipJobExpire } from './handlers/zip-jobs.js'
import { handleShotListUpload } from './handlers/shotListUpload.js'
import { handleSuggestPoseTags, handleTidyPoseTags } from './handlers/poseTags.js'
import { handleCutout } from './handlers/cutout.js'
import { handleStorageCheck } from './handlers/storageCheck.js'
import { handleStorageCheckDelete } from './handlers/storageCheckDelete.js'
import { handleAccountDisable, handleAccountDelete } from './handlers/adminAccounts.js'

// Re-exported so the Workflows binding (see wrangler.jsonc) can find the
// class -- Cloudflare's Workflows runtime looks for the named export in
// the final bundled Worker script.
export { ZipQueueWorkflow } from './workflows/zipQueueWorkflow.js'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Share-Token, X-Download-Pin, X-Hires, X-Download-Size, X-Pose-Unlock, X-Person-Token',
  // Lets the browser cache preflight results instead of sending a fresh
  // OPTIONS request before every single call -- confirmed today that
  // this was roughly doubling real network traffic on any multi-request
  // flow (ZIP downloads especially). Only affects preflight caching;
  // has no effect on the actual GET/POST/DELETE responses.
  'Access-Control-Max-Age': '86400',
}

function ipKey(request) {
  return request.headers.get('CF-Connecting-IP') || 'unknown'
}

function rateLimitedResponse() {
  return new Response(JSON.stringify({ ok: false, error: 'Too many requests. Please slow down.' }), {
    status: 429,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
      'Retry-After': '60',
    }
  })
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    }

    const url = new URL(request.url)
    const pathname = url.pathname
    const ip = ipKey(request)

    try {
      // ── Upload (no rate limit — JWT auth is the protection) ────────────
      if (request.method === 'POST' && pathname === '/upload') {
        return await handleUpload(request, env, CORS_HEADERS)
      }

      // ── Shot list reference upload (public, 20/min per IP) ─────────────
      // No login: the list's share token + the visitor's viewer id, checked
      // again by record_shot_list_upload in the database.
      if (request.method === 'POST' && pathname === '/shot-list-upload') {
        const { success } = await env.RATE_LIMIT_SHOT_LIST.limit({ key: ip })
        if (!success) return rateLimitedResponse()
        return await handleShotListUpload(request, env, CORS_HEADERS)
      }

      // ── Ad maker: take the background out of a photo (JWT, 20/min) ─────
      if (request.method === 'POST' && pathname === '/cutout') {
        return await handleCutout(request, env, CORS_HEADERS)
      }

      // ── AI pose-tag suggestions (JWT + account flag + daily cap) ───────
      if (request.method === 'POST' && pathname === '/poses/suggest-tags') {
        return await handleSuggestPoseTags(request, env, CORS_HEADERS)
      }
      if (request.method === 'POST' && pathname === '/poses/tidy-tags') {
        return await handleTidyPoseTags(request, env, CORS_HEADERS)
      }

      if (request.method === 'POST' && pathname === '/admin/storage-check') {
        return await handleStorageCheck(request, env, CORS_HEADERS)
      }
      if (request.method === 'POST' && pathname === '/admin/storage-check/delete') {
        return await handleStorageCheckDelete(request, env, CORS_HEADERS)
      }

      if (request.method === 'POST' && pathname === '/admin/accounts/disable') {
        return await handleAccountDisable(request, env, CORS_HEADERS)
      }
      if (request.method === 'POST' && pathname === '/admin/accounts/delete') {
        return await handleAccountDelete(request, env, CORS_HEADERS)
      }

      // ── Watermark upload (no rate limit — JWT auth is the protection) ──
      if (request.method === 'POST' && pathname === '/watermark-upload') {
        return await handleWatermarkUpload(request, env, CORS_HEADERS)
      }

      // ── Downloads (100/min per IP) ─────────────────────────────────────
      if (request.method === 'GET' && pathname.startsWith('/download/')) {
        const { success } = await env.RATE_LIMIT_DOWNLOAD.limit({ key: ip })
        if (!success) return rateLimitedResponse()
        return await handleDownload(request, env, CORS_HEADERS)
      }

      if (request.method === 'POST' && pathname === '/download-zip') {
        const { success } = await env.RATE_LIMIT_DOWNLOAD.limit({ key: ip })
        if (!success) return rateLimitedResponse()
        return await handleZip(request, env, CORS_HEADERS)
      }

      if (request.method === 'POST' && pathname === '/zip-jobs') {
        const { success } = await env.RATE_LIMIT_DOWNLOAD.limit({ key: ip })
        if (!success) return rateLimitedResponse()
        return await handleZipJobs(request, env, CORS_HEADERS)
      }

      if (request.method === 'GET' && pathname.startsWith('/zip-jobs/') && pathname.endsWith('/download')) {
        const { success } = await env.RATE_LIMIT_DOWNLOAD.limit({ key: ip })
        if (!success) return rateLimitedResponse()
        const jobId = pathname.split('/')[2]
        return await handleZipJobDownload(request, env, CORS_HEADERS, jobId)
      }

      if (request.method === 'GET' && pathname.startsWith('/zip-jobs/') && !pathname.endsWith('/download')) {
        const jobId = pathname.split('/')[2]
        return await handleZipJobStatus(request, env, CORS_HEADERS, jobId)
      }

      // v1.5.8: manual expire (Maintenance tab, photographer JWT only)
      if (request.method === 'DELETE' && pathname.startsWith('/zip-jobs/') && pathname.split('/').length === 3) {
        const jobId = pathname.split('/')[2]
        return await handleZipJobExpire(request, env, CORS_HEADERS, jobId)
      }

      // Contract PDF download -- same rate-limit bucket as image downloads,
      // since this is serving a real document on the client's behalf, not
      // a static/cosmetic asset like a logo.
      if (request.method === 'GET' && pathname.startsWith('/contract-pdf/')) {
        const { success } = await env.RATE_LIMIT_DOWNLOAD.limit({ key: ip })
        if (!success) return rateLimitedResponse()
        return await handleContractPdf(request, env, CORS_HEADERS)
      }

      // ── Unthrottled routes ─────────────────────────────────────────────
      if (request.method === 'GET' && pathname.startsWith('/preview/')) {
        return await handlePreview(request, env, CORS_HEADERS)
      }
      if (request.method === 'GET' && pathname.startsWith('/original/')) {
        return await handleOriginal(request, env, CORS_HEADERS)
      }
      if (request.method === 'DELETE' && pathname.startsWith('/delete/')) {
        return await handleDelete(request, env, CORS_HEADERS)
      }
      if (request.method === 'GET' && pathname.startsWith('/watermark/')) {
        return await handleWatermarkServe(request, env, CORS_HEADERS)
      }
      if (request.method === 'GET' && pathname.startsWith('/logo/')) {
        return await handleLogoServe(request, env, CORS_HEADERS)
      }
      if (request.method === 'GET' && pathname.startsWith('/avatar/')) {
        return await handleAvatarServe(request, env, CORS_HEADERS)
      }
      if (request.method === 'GET' && pathname.startsWith('/microsite-hero/')) {
        return await handleMicrositeHeroServe(request, env, CORS_HEADERS)
      }

      // ── PDF upload (internal — service role key auth) ──
      if (request.method === 'POST' && pathname === '/upload-pdf') {
        return await handlePdfUpload(request, env, CORS_HEADERS)
      }

      return new Response(JSON.stringify({ ok: false, error: 'Not found' }), {
        status: 404,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
      })
    } catch (err) {
      console.error('Worker unhandled error:', err)
      return new Response(JSON.stringify({ ok: false, error: 'Internal server error' }), {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
      })
    }
  }
}
