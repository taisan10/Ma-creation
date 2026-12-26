"use client";

import { useState } from "react";
import { ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface CourseThumbnailProps {
  src?: string | null;
  alt: string;
  className?: string;
  iconClassName?: string;
}

/**
 * Renders a course thumbnail directly from the public read-only media URL
 * (served via Caddy /media/* in production or Next.js rewrite in local dev).
 * Also supports local blob: previews prior to upload.
 */
export function CourseThumbnail({
  src,
  alt,
  className,
  iconClassName,
}: CourseThumbnailProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;

  return (
    <div
      className={cn(
        "relative flex items-center justify-center overflow-hidden rounded border border-border/60 bg-muted/40 shrink-0",
        className,
      )}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src!}
          alt={alt}
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => setFailedSrc(src ?? null)}
        />
      ) : (
        <ImageIcon className={cn("h-3.5 w-3.5 text-muted-foreground/60", iconClassName)} />
      )}
    </div>
  );
}
