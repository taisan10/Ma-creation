import { VideoService } from '../services/video.service.js'

export async function requestPlaybackToken(req, res) {
  const result = await VideoService.requestPlaybackToken({
    video: req.video,
    userId: req.user.sub,
    ip: req.ip,
    playbackLocked: req.user.playbackLocked,
    isAdmin: req.user.role === 'admin',
    userAgent: req.headers['user-agent'],
  })
  res.json({ success: true, ...result })
}

export async function reportWatchEvent(req, res) {
  const result = await VideoService.reportWatchEvent({
    token: req.body.token,
    type: req.body.type,
    seconds: req.body.seconds,
    positionSeconds: req.body.positionSeconds,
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
    isAdmin: req.user.role === 'admin',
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

export function verifyStreamToken(req, res, next) {

  try {
    req.streamAuth = VideoService.verifyStreamTokenPayload({
      st: req.query?.st,
      videoId: req.params.videoId,
    })
    next()
  } catch (err) {
    next(err)
  }
}

export async function getHlsManifest(req, res) {
  const content = await VideoService.getHlsManifestContent({
    video: req.video,
    userId: req.user.sub,
    queryToken: req.query?.token,
  })

  res.set({
    'Content-Type': 'application/vnd.apple.mpegurl',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
  })

  res.send(content)
}

export async function getHlsSegment(req, res) {
  const { vid, dir } = req.streamAuth
  const resource = await VideoService.getHlsSegmentResource({
    segment: req.params.segment,
    videoId: vid,
    dir,
    st: req.query.st,
    queryTk: req.query?.tk,
  })

  res.set({
    'Content-Type': resource.isPlaylist ? 'application/vnd.apple.mpegurl' : 'video/MP2T',
    'Cache-Control': resource.isPlaylist
      ? 'no-cache, no-store, must-revalidate'
      : 'public, max-age=31536000, immutable',
  })

  if (resource.isPlaylist) {
    return res.send(resource.content)
  }

  resource.stream.pipe(res)
}



