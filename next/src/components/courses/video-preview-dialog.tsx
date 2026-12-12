"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import Hls, {
  type ErrorData,
  type HlsConfig,
  type Loader,
  type LoaderCallbacks,
  type LoaderConfiguration,
  type LoaderContext,
  type LoaderStats,
  type LoadPolicy,
} from "hls.js";
import {
  Loader2,
  AlertCircle,
  ShieldCheck,
  RefreshCw,
  Copy,
  Check,
  Layers,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, ApiError, getValidToken, tryRefreshToken, getDirectApiUrl } from "@/lib/api";
import { useAuthStore } from "@/store/use-auth-store";
import type { VideoItem } from "@/hooks/queries/use-courses";

interface VideoPreviewDialogProps {
  video: VideoItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isDraft?: boolean;
}

interface StreamDiagnostic {
  stage: string;
  httpStatus?: number;
  backendCode?: string;
  hlsDetails?: string;
  message: string;
  requestId?: string;
  url?: string;
}

interface QualityOption {
  index: number;
  label: string;
  codec?: string;
}

interface PlaybackTokenResponse {
  url?: string;
  sessionToken: string;
  expiresAt?: string;
}

const NON_RETRYABLE_HTTP = new Set([400, 401, 403, 404, 410, 422, 423, 429]);
const NON_RECOVERABLE_MEDIA_DETAILS = new Set<string>([
  Hls.ErrorDetails.BUFFER_ADD_CODEC_ERROR,
  Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR,
]);

function mapStageFromDetails(details: string): string {
  if (details.includes("manifest")) return "Master Manifest";
  if (details.includes("level")) return "Variant Playlist";
  if (details.includes("key")) return "AES-128 Key";
  if (details.includes("frag")) return "Video Segment (.ts)";
  if (details.includes("buffer") || details.includes("Codec")) return "Media Decoder";
  return "HLS Stream";
}

function parseXhrErrorBody(networkDetails: unknown): {
  code?: string;
  message?: string;
  requestId?: string;
} {
  if (!networkDetails || typeof networkDetails !== "object") return {};
  const xhr = networkDetails as XMLHttpRequest;

  let requestId: string | undefined;
  try {
    requestId = xhr.getResponseHeader?.("X-Request-Id") || undefined;
  } catch {
    // Ignore CORS-restricted header access
  }

  try {
    let raw = "";
    if (xhr.response instanceof ArrayBuffer) {
      raw = new TextDecoder().decode(xhr.response);
    } else if (typeof xhr.response === "string") {
      raw = xhr.response;
    } else if (
      (!xhr.responseType || xhr.responseType === "text") &&
      typeof xhr.responseText === "string"
    ) {
      raw = xhr.responseText;
    }
    if (!raw) return { requestId };

    const parsed = JSON.parse(raw) as { 
      code?: unknown; 
      message?: unknown;
      requestId?: unknown; 
    };
    return {
      code: typeof parsed?.code === "string" ? parsed.code : undefined,
      message: typeof parsed?.message === "string" ? parsed.message : undefined,
      requestId: typeof parsed?.requestId === "string" ? parsed.requestId : requestId,
    };
  } catch {
    return { requestId };
  }
}

function buildLoadPolicy(maxTransientRetries: number, maxLoadTimeMs = 20000): LoadPolicy {
  return {
    default: {
      maxTimeToFirstByteMs: 10000,
      maxLoadTimeMs,
      timeoutRetry: {
        maxNumRetry: 1,
        retryDelayMs: 500,
        maxRetryDelayMs: 1500,
        backoff: "linear",
      },
      errorRetry: {
        maxNumRetry: maxTransientRetries,
        retryDelayMs: 500,
        maxRetryDelayMs: 2000,
        backoff: "exponential",
        shouldRetry: (_retryConfig, retryCount, _isTimeout, loaderResponse, defaultRetry) => {
          const code = loaderResponse?.code;
          if (typeof code === "number" && NON_RETRYABLE_HTTP.has(code)) {
            return false; // Instant fail on 401/403/404/423/429
          }
          return defaultRetry && retryCount < maxTransientRetries;
        },
      },
    },
  };
}

function createAuthHlsLoader(
  onHttpDiagnostic: (info: {
    url: string;
    httpStatus: number;
    backendCode?: string;
    message?: string;
    requestId?: string;
  }) => void
) {
  const BaseLoaderCtor = Hls.DefaultConfig.loader;

  return class AuthHlsLoader implements Loader<LoaderContext> {
    private hlsConfig: HlsConfig;
    private inner: Loader<LoaderContext>;
    private aborted = false;
    private destroyed = false;

    constructor(config: HlsConfig) {
      this.hlsConfig = config;
      this.inner = new BaseLoaderCtor(config);
    }

    get context(): LoaderContext | null {
      return this.inner.context;
    }

    get stats(): LoaderStats {
      return this.inner.stats;
    }

    getCacheAge(): number | null {
      return this.inner.getCacheAge?.() ?? null;
    }

    getResponseHeader(name: string): string | null {
      return this.inner.getResponseHeader?.(name) ?? null;
    }

    abort(): void {
      this.aborted = true;
      this.inner.abort();
    }

    destroy(): void {
      this.destroyed = true;
      this.inner.destroy();
    }

    load(
      context: LoaderContext,
      config: LoaderConfiguration,
      callbacks: LoaderCallbacks<LoaderContext>
    ): void {
      this.aborted = false;

      const startWithToken = async () => {
        const token = await getValidToken();
        if (this.aborted || this.destroyed) return;

        const baseContext: LoaderContext = {
          ...context,
          headers: {
            ...(context.headers || {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        };

        let retriedAfter401 = false;

        const wrappedCallbacks: LoaderCallbacks<LoaderContext> = {
          ...callbacks,
          onError: async (error, errContext, networkDetails, stats) => {
            if (this.aborted || this.destroyed) return;

            if (error.code === 401 && !retriedAfter401) {
              retriedAfter401 = true;
              const freshToken = await tryRefreshToken();
              if (this.aborted || this.destroyed) return;

              if (freshToken) {
                this.inner.destroy();
                this.inner = new BaseLoaderCtor(this.hlsConfig);
                const retryContext: LoaderContext = {
                  ...context,
                  headers: {
                    ...(context.headers || {}),
                    Authorization: `Bearer ${freshToken}`,
                  },
                };
                this.inner.load(retryContext, config, {
                  ...callbacks,
                  onError: (retryErr, retryCtx, retryNet, retryStats) => {
                    const parsed = parseXhrErrorBody(retryNet);
                    onHttpDiagnostic({
                      url: retryCtx.url,
                      httpStatus: retryErr.code,
                      backendCode: parsed.code,
                      message: parsed.message || retryErr.text,
                      requestId: parsed.requestId,
                    });
                    callbacks.onError(retryErr, retryCtx, retryNet, retryStats);
                  },
                });
                return;
              }
            }

            const parsed = parseXhrErrorBody(networkDetails);
            onHttpDiagnostic({
              url: errContext.url,
              httpStatus: error.code,
              backendCode: parsed.code,
              message: parsed.message || error.text,
              requestId: parsed.requestId,
            });
            callbacks.onError(error, errContext, networkDetails, stats);
          },
        };

        this.inner.load(baseContext, config, wrappedCallbacks);
      };

      void startWithToken();
    }
  };
}

export function VideoPreviewDialog({
  video,
  open,
  onOpenChange,
  isDraft = false,
}: VideoPreviewDialogProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [isVideoMounted, setIsVideoMounted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [diagnostic, setDiagnostic] = useState<StreamDiagnostic | null>(null);
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [selectedLevel, setSelectedLevel] = useState<number>(-1);
  const [activeInfo, setActiveInfo] = useState<{ resolution?: string; codec?: string }>({});
  const [retrySeed, setRetrySeed] = useState(0);
  const [copiedDiag, setCopiedDiag] = useState(false);

  const setVideoNode = useCallback((node: HTMLVideoElement | null) => {
    videoRef.current = node;
    setIsVideoMounted(Boolean(node));
  }, []);

  const handleOpenChange = useCallback(
    (isOpen: boolean) => {
      if (!isOpen) {
        setLoading(true);
        setDiagnostic(null);
        setQualities([]);
        setSelectedLevel(-1);
        setActiveInfo({});
      }
      onOpenChange(isOpen);
    },
    [onOpenChange]
  );

  const handleQualityChange = (levelIndex: number) => {
    setSelectedLevel(levelIndex);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIndex; // -1 = Auto ABR
    }
  };

  const handleCopyDiagnostic = async () => {
    if (!diagnostic || !video) return;
    const payload = JSON.stringify(
      {
        videoId: video._id,
        title: video.title,
        ...diagnostic,
      },
      null,
      2
    );
    try {
      await navigator.clipboard?.writeText(payload);
      setCopiedDiag(true);
      setTimeout(() => setCopiedDiag(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!open || !video || !videoEl || !isVideoMounted) return;

    let isMounted = true;
    let hls: Hls | null = null;
    let lastHttpDiag: {
      url: string;
      httpStatus: number;
      backendCode?: string;
      message?: string;
      requestId?: string;
    } | null = null;

    let mediaRecoverAttempts = 0;
    let lastMediaRecoverTs = 0;

    setLoading(true);
    setDiagnostic(null);

    const stopLoading = () => {
      if (isMounted) setLoading(false);
    };

    const failWith = (diag: StreamDiagnostic) => {
      if (!isMounted) return;
      setDiagnostic(diag);
      setLoading(false);
      if (hls) {
        hls.destroy();
        hls = null;
        hlsRef.current = null;
      }
    };

    const watchdogTimer = setTimeout(() => {
      if (isMounted) {
        failWith({
          stage: "Connection Timeout",
          hlsDetails: "streamInitTimeout",
          message:
            lastHttpDiag?.message ||
            "Stream timed out after 15s waiting for manifest/segments. Check backend, MinIO, or CORS.",
          httpStatus: lastHttpDiag?.httpStatus,
          backendCode: lastHttpDiag?.backendCode,
          requestId: lastHttpDiag?.requestId,
          url: lastHttpDiag?.url,
        });
      }
    }, 15000);

    const clearWatchdog = () => clearTimeout(watchdogTimer);

    videoEl.addEventListener("playing", stopLoading);
    videoEl.addEventListener("canplay", stopLoading);
    videoEl.addEventListener("loadeddata", stopLoading);

    async function initStream() {
      try {
        // Pre-validate playback session & trigger api()'s built-in 401 -> refresh -> retry flow
        const playback = await api<PlaybackTokenResponse>(
          `/videos/${encodeURIComponent(video!._id)}/playback-token`,
          { method: "POST" }
        );
        if (!isMounted) return;

        const token = (await getValidToken()) || useAuthStore.getState().token;
        if (!isMounted) return;

        if (!token) {
          clearWatchdog();
          failWith({
            stage: "Authentication",
            httpStatus: 401,
            backendCode: "SESSION_EXPIRED",
            message: "Admin session expired. Please sign in again.",
          });
          return;
        }

        const streamEndpoint =
          playback.url && playback.url.startsWith("/api/")
            ? playback.url.slice(4)
            : `/videos/${encodeURIComponent(video!._id)}/hls/manifest.m3u8`;
        const manifestUrl = getDirectApiUrl(streamEndpoint);

        if (Hls.isSupported()) {
          const AuthLoader = createAuthHlsLoader((diag) => {
            lastHttpDiag = diag;
          });

          hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            backBufferLength: 90,
            loader: AuthLoader,
            manifestLoadPolicy: buildLoadPolicy(1, 15000),
            playlistLoadPolicy: buildLoadPolicy(1, 15000),
            keyLoadPolicy: buildLoadPolicy(1, 12000),
            fragLoadPolicy: buildLoadPolicy(2, 25000),
            xhrSetup: (xhr) => {
              xhr.withCredentials = true;
            },
          });
          hlsRef.current = hls;

          hls.loadSource(manifestUrl);
          hls.attachMedia(videoEl!);

          hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
            if (!isMounted) return;
            clearWatchdog();
            setLoading(false);

            const parsedLevels: QualityOption[] = data.levels.map((lvl, idx) => ({
              index: idx,
              label: lvl.height ? `${lvl.height}p` : `Track ${idx + 1}`,
              codec: lvl.videoCodec || lvl.codecs,
            }));
            setQualities(parsedLevels);

            const first = data.levels[0];
            if (first) {
              setActiveInfo({
                resolution: first.height ? `${first.width}x${first.height}` : undefined,
                codec: first.videoCodec || first.codecs,
              });
            }

            videoEl!.muted = true;
            videoEl!.play().catch(() => {});
          });

          hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
            if (!isMounted || !hls) return;
            const lvl = hls.levels[data.level];
            if (lvl) {
              setActiveInfo({
                resolution: lvl.height ? `${lvl.width}x${lvl.height}` : undefined,
                codec: lvl.videoCodec || lvl.codecs,
              });
            }
          });

          hls.on(Hls.Events.FRAG_BUFFERED, () => {
            if (isMounted) {
              clearWatchdog();
              setLoading(false);
            }
          });

          hls.on(Hls.Events.ERROR, (_event, data: ErrorData) => {
            if (!data.fatal || !isMounted) return;

            const status = data.response?.code ?? lastHttpDiag?.httpStatus;
            const stage = mapStageFromDetails(data.details);
            const backendCode = lastHttpDiag?.backendCode;
            const backendMsg = lastHttpDiag?.message;

            // 1. Handle Fatal Media/Codec Errors (Strict Time-Window Guard)
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
              const now = performance.now();
              if (
                NON_RECOVERABLE_MEDIA_DETAILS.has(data.details) ||
                mediaRecoverAttempts >= 2
              ) {
                clearWatchdog();
                failWith({
                  stage,
                  hlsDetails: data.details,
                  message:
                    data.reason ||
                    "Browser MSE cannot decode this video stream (check H.264 + yuv420p encoding).",
                });
                return;
              }

              if (now - lastMediaRecoverTs > 5000) {
                mediaRecoverAttempts = 0;
              }
              lastMediaRecoverTs = now;
              mediaRecoverAttempts += 1;

              if (mediaRecoverAttempts === 1) {
                hls?.recoverMediaError();
              } else {
                hls?.swapAudioCodec();
                hls?.recoverMediaError();
              }
              return;
            }

            // 2. Fatal Network / Key / Other Errors -> Show Diagnostic Immediately
            clearWatchdog();
            const isCorsOrOffline = status === 0;
            failWith({
              stage,
              httpStatus: status,
              backendCode,
              hlsDetails: data.details,
              requestId: lastHttpDiag?.requestId,
              url: data.url || lastHttpDiag?.url,
              message: isCorsOrOffline
                ? "Network/CORS error reaching backend stream API. Check server & CORS origin."
                : backendMsg || data.error?.message || "Failed to load or decrypt HLS stream.",
            });
          });
        } else if (
          videoEl!.canPlayType("application/vnd.apple.mpegurl") === "probably" ||
          videoEl!.canPlayType("application/vnd.apple.mpegurl") === "maybe"
        ) {
          // Safari / iOS native fallback uses scoped UUID sessionToken (avoid duplicate ?token= if backend url already includes it)
          const safariManifestUrl = manifestUrl.includes("token=")
            ? manifestUrl
            : `${manifestUrl}${manifestUrl.includes("?") ? "&" : "?"}token=${encodeURIComponent(playback.sessionToken)}`;
          videoEl!.src = safariManifestUrl;
          videoEl!.onloadedmetadata = () => {
            if (isMounted) {
              clearWatchdog();
              setLoading(false);
              videoEl!.muted = true;
              videoEl!.play().catch(() => {});
            }
          };
          videoEl!.onerror = () => {
            clearWatchdog();
            failWith({
              stage: "Native HLS Player",
              hlsDetails: "nativeMediaError",
              message: "Failed to stream video in Safari native player.",
            });
          };
        } else {
          clearWatchdog();
          failWith({
            stage: "Browser Support",
            message: "Your browser does not support HLS playback.",
          });
        }
      } catch (err: unknown) {
        if (!isMounted) return;
        clearWatchdog();
        if (err instanceof ApiError) {
          failWith({
            stage: "Playback Token",
            httpStatus: err.status,
            backendCode: err.code,
            message: err.message,
          });
          return;
        }
        failWith({
          stage: "Initialization",
          message: err instanceof Error ? err.message : "Initialization error",
        });
      }
    }

    initStream();

    return () => {
      isMounted = false;
      clearTimeout(watchdogTimer);
      videoEl.removeEventListener("playing", stopLoading);
      videoEl.removeEventListener("canplay", stopLoading);
      videoEl.removeEventListener("loadeddata", stopLoading);
      if (hls) {
        hls.destroy();
        hls = null;
      }
      hlsRef.current = null;
      videoEl.pause();
      videoEl.removeAttribute("src");
      videoEl.load();
    };
  }, [open, video, isVideoMounted, retrySeed]);

  if (!video) return null;

  const minutes = Math.floor((video.durationSeconds || 0) / 60);
  const seconds = (video.durationSeconds || 0) % 60;
  const durationText = `${minutes}m ${seconds}s`;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[760px] p-0 overflow-hidden bg-background">
        <DialogHeader className="p-4 pb-2 border-b border-border/60">
          <div className="flex items-center justify-between pr-6 gap-3">
            <div className="min-w-0">
              <DialogTitle className="text-base font-semibold tracking-tight truncate max-w-[500px]">
                {video.title}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Lesson Order #{video.order + 1} · Duration: {durationText}
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {qualities.length > 0 && (
                <div className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px]">
                  <Layers className="h-3 w-3 text-muted-foreground" />
                  <select
                    aria-label="Stream Quality"
                    value={selectedLevel}
                    onChange={(e) => handleQualityChange(Number(e.target.value))}
                    className="bg-transparent text-xs outline-none cursor-pointer"
                  >
                    <option value={-1}>Auto ABR</option>
                    {qualities.map((q) => (
                      <option key={q.index} value={q.index}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <Badge variant="outline" className="text-[10px] text-muted-foreground gap-1">
                <ShieldCheck className="h-3 w-3 text-emerald-500" />
                AES-128 HLS
              </Badge>
              {isDraft && (
                <Badge
                  variant="outline"
                  className="text-[10px] border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                >
                  Draft Preview
                </Badge>
              )}
            </div>
          </div>
        </DialogHeader>

        <div className="relative aspect-video w-full bg-black flex items-center justify-center">
          {loading && !diagnostic && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 z-10 text-white">
              <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
              <p className="text-xs text-muted-foreground">Connecting to HLS stream…</p>
            </div>
          )}

          {diagnostic && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/92 z-10 p-6 text-center">
              <AlertCircle className="h-8 w-8 text-destructive" />
              <div className="space-y-1 max-w-md">
                <p className="text-sm font-semibold text-white">
                  {diagnostic.stage} Failed
                  {typeof diagnostic.httpStatus === "number"
                    ? ` (HTTP ${diagnostic.httpStatus})`
                    : ""}
                </p>
                <p className="text-xs text-zinc-300">{diagnostic.message}</p>
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1 text-[11px] font-mono text-zinc-400">
                  {diagnostic.hlsDetails && (
                    <span className="px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700">
                      {diagnostic.hlsDetails}
                    </span>
                  )}
                  {diagnostic.backendCode && (
                    <span className="px-2 py-0.5 rounded bg-destructive/20 text-red-300 border border-destructive/40">
                      {diagnostic.backendCode}
                    </span>
                  )}
                  {diagnostic.requestId && (
                    <span className="px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700">
                      reqId: {diagnostic.requestId}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 text-xs gap-1.5"
                  onClick={() => setRetrySeed((s) => s + 1)}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry Stream
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5 border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                  onClick={handleCopyDiagnostic}
                >
                  {copiedDiag ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Debug Info
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          <video
            ref={setVideoNode}
            controls
            playsInline
            className="h-full w-full object-contain"
          />
        </div>

        {(activeInfo.resolution || activeInfo.codec) && !diagnostic && (
          <div className="px-4 py-2 border-t border-border/60 bg-muted/20 flex items-center justify-between text-[11px] font-mono text-muted-foreground">
            <span>Active Stream: {activeInfo.resolution || "ABR"}</span>
            {activeInfo.codec && <span className="truncate max-w-[320px]">Codec: {activeInfo.codec}</span>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}