"use client";

import { useEffect, useState } from "react";
import { ImageIcon } from "lucide-react";
import { API_URL, getValidToken } from "@/lib/api";
import { cn } from "@/lib/utils";

interface CourseThumbnailProps {
  src?: string | null;
  alt: string;
  className?: string;
  iconClassName?: string;
}

function resolveThumbnailUrl(src: string): string {
  if (/^https?:\/\//i.test(src) || src.startsWith("blob:")) return src;
  // Backend emits "/api/courses/:id/thumbnail?v=...". If API_URL is an absolute
  // cross-origin backend URL, swap in its origin so the request reaches Express.
  if (src.startsWith("/api/") && /^https?:\/\//i.test(API_URL)) {
    const base = API_URL.replace(/\/api\/?$/, "");
    return `${base}${src}`;
  }
  return src;
}

/**
 * Renders a private course thumbnail fetched via the authenticated proxy route.
 * Uses Authorization: Bearer <token> (matching backend authenticate middleware)
 * and revokes object URLs on cleanup to avoid memory leaks.
 */
export function CourseThumbnail({
  src,
  alt,
  className,
  iconClassName,
}: CourseThumbnailProps) {
  const isLocalBlob = Boolean(src?.startsWith("blob:"));
  const [fetched, setFetched] = useState<{ src: string; objectUrl: string } | null>(null);

  useEffect(() => {
    if (!src || isLocalBlob) return;

    const controller = new AbortController();
    let createdUrl: string | null = null;

    (async () => {
      try {
        const token = await getValidToken();
        if (!token || controller.signal.aborted) return;

        const res = await fetch(resolveThumbnailUrl(src), {
          headers: { Authorization: `Bearer ${token}` },
          credentials: "include",
          signal: controller.signal,
        });

        if (!res.ok || controller.signal.aborted) return;

        const blob = await res.blob();
        if (controller.signal.aborted) return;

        createdUrl = URL.createObjectURL(blob);
        setFetched({ src, objectUrl: createdUrl });
      } catch {
        // Fallback icon renders silently on abort or 404/network error
      }
    })();

    return () => {
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [src, isLocalBlob]);

  const activeUrl = isLocalBlob ? src : fetched && fetched.src === src ? fetched.objectUrl : null;

  return (
    <div
      className={cn(
        "relative flex items-center justify-center overflow-hidden rounded border border-border/60 bg-muted/40 shrink-0",
        className,
      )}
    >
      {activeUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={activeUrl}
          alt={alt}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      ) : (
        <ImageIcon className={cn("h-3.5 w-3.5 text-muted-foreground/60", iconClassName)} />
      )}
    </div>
  );
}
