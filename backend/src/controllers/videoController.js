import { VideoService } from '../services/video.service.js'
import { minioClient, VIDEO_BUCKET } from '../config/minio.js'
import { AppError } from '../utils/AppError.js'
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'



export async function requestPlaybackToken(req, res) {
  const result = await VideoService.requestPlaybackToken({
    video: req.video,
    userId: req.user.sub,
    ip: req.ip,
    playbackLocked: req.user.playbackLocked,
    userAgent: req.headers['user-agent'],
  })
  res.json({ success: true, ...result })
}

export async function reportWatchEvent(req, res) {
  const result = await VideoService.reportWatchEvent({
    token: req.body.token,
    type: req.body.type,
    seconds: req.body.seconds,
    userId: req.user.sub,
    videoId: req.params.videoId,
  })
  res.json({ success: true, ...result })
}

export async function getVideoKey(req, res) {
  const keyBuffer = await VideoService.getVideoKey({
    video: req.video,
    userId: req.user.sub,
    playbackLocked: req.user.playbackLocked,
    req,
  })

  res.set({
    'Content-Type': 'application/octet-stream',
    'Content-Length': keyBuffer.length,
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    'Pragma': 'no-cache',
  })

  res.send(keyBuffer)
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function verifyStreamToken(req, res, next) {
  const st = req.query?.st
  if (!st || typeof st !== 'string') {
    return next(new AppError('Stream token required', 401, 'UNAUTHORIZED'))
  }
  try {
    const payload = jwt.verify(st, env.streamTokenSecret)
    if (payload.typ !== 'hls' || payload.vid !== req.params.videoId || !payload.dir) {
      return next(new AppError('Invalid stream token scope', 403, 'FORBIDDEN'))
    }
    req.streamAuth = payload
    next()
  } catch {
    return next(new AppError('Stream token expired or invalid', 401, 'UNAUTHORIZED'))
  }
}

export async function getHlsManifest(req, res) {
  const video = req.video
  if (!video.isHlsReady || !video.hlsManifestKey) {
    throw new AppError('HLS stream not ready for this video', 404, 'HLS_NOT_READY')
  }

  res.set({
    'Content-Type': 'application/vnd.apple.mpegurl',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
  })

  // Agar query parameter mein token aaya hai (Flutter / Mobile player / Browser HLS)
 
    const stream = await minioClient.getObject(VIDEO_BUCKET, video.hlsManifestKey)
    const chunks = []
    for await (const chunk of stream) {
      chunks.push(chunk)
    }
    let content = Buffer.concat(chunks).toString('utf-8')

    const st = jwt.sign(
    { typ: 'hls', vid: String(video._id), dir: video.hlsDirectory, sub: req.user.sub },
    env.streamTokenSecret,
    { expiresIn: '30m' }
  )

  const token = typeof req.query?.token === 'string' ? req.query.token : null
  const tkSuffix = token && UUID_REGEX.test(token) ? `&tk=${encodeURIComponent(token)}` : ''

    // Append ?token= to child variant playlists (res_1080p.m3u8, res_720p.m3u8, res_360p.m3u8)
    content = content.replace(
      /(res_\w+\.m3u8)(?!\?)/g,
    `$1?st=${encodeURIComponent(st)}${tkSuffix}`
  )

    
    return res.send(content)
  }

  

export async function getHlsSegment(req, res) {
  const segment = req.params.segment
  const { vid, dir } = req.streamAuth

  // Security check against path traversal
    if (!/^(master\.m3u8|res_\w+\.m3u8|res_\w+_seg_\d+\.ts)$/.test(segment)) {
    throw new AppError('Invalid segment requested', 400, 'BAD_REQUEST')
  }


  const isplaylist = segment.endsWith('.m3u8');
  res.set({
    'Content-Type': isplaylist ? 'application/vnd.apple.mpegurl' : 'video/MP2T',
    'Cache-Control': isplaylist ? 'no-cache, no-store, must-revalidate' : 'public, max-age=31536000, immutable',
  })

  const objectKey = `${dir}/${segment}`
  
  // For variant playlists (res_1080p.m3u8, etc.), propagate token into key URI and segments
  if (isplaylist) {
    const stream = await minioClient.getObject(VIDEO_BUCKET, objectKey)
    const chunks = []
    for await (const chunk of stream) {
      chunks.push(chunk)
    }
    let content = Buffer.concat(chunks).toString('utf-8')

     const st = encodeURIComponent(req.query.st)
    const tk = typeof req.query?.tk === 'string' && UUID_REGEX.test(req.query.tk) ? req.query.tk : null


     if (tk) {
    content = content.replace(
      new RegExp(`(/api/videos/${vid}/key)(?!\\?token=)`, 'g'),
        `$1?token=${encodeURIComponent(tk)}`
    )
  }
    content = content.replace(
     /(res_\w+_seg_\d+\.ts)(?!\?st=)/g,
      `$1?st=${st}`
    )
    return res.send(content)
  }
 const stream = await minioClient.getObject(VIDEO_BUCKET, objectKey)
  stream.pipe(res)
}
