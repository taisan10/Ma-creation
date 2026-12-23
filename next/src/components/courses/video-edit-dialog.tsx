"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCourseMutations, type VideoItem } from "@/hooks/queries/use-courses";
import { toast } from "sonner";

interface VideoEditDialogProps {
  courseId: string;
  video: VideoItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function VideoEditDialog({
  courseId,
  video,
  open,
  onOpenChange,
}: VideoEditDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold tracking-tight">
            Edit Video Lesson
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Update lesson metadata, watch quota override, or student visibility.
          </DialogDescription>
        </DialogHeader>

        {open && video ? (
          <VideoEditForm
            key={video._id}
            courseId={courseId}
            video={video}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function VideoEditForm({
  courseId,
  video,
  onClose,
}: {
  courseId: string;
  video: VideoItem;
  onClose: () => void;
}) {
  const { updateVideo } = useCourseMutations();

  const [title, setTitle] = useState(video.title);
  const [description, setDescription] = useState(video.description ?? "");
  const [multiplier, setMultiplier] = useState(
    video.maxWatchMultiplier != null ? String(video.maxWatchMultiplier) : "",
  );
  const [isActive, setIsActive] = useState(Boolean(video.active));

  const isReady = video.status === "READY";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      toast.error("Lesson title is required");
      return;
    }

    let parsedMultiplier: number | null = null;
    if (multiplier.trim() !== "") {
      const value = Number(multiplier);
      if (!Number.isFinite(value) || value < 1 || value > 10) {
        toast.error("Watch multiplier must be between 1 and 10");
        return;
      }
      parsedMultiplier = value;
    }

    try {
      await updateVideo.mutateAsync({
        videoId: video._id,
        courseId,
        data: {
          title: cleanTitle,
          description: description.trim(),
          maxWatchMultiplier: parsedMultiplier,
          ...(isReady ? { active: isActive } : {}),
        },
      });
      onClose();
    } catch {
      // Handled by hook
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pt-2">
      <div className="space-y-1.5">
        <Label htmlFor="video-edit-title" className="text-xs font-medium">
          Lesson Title <span className="text-destructive">*</span>
        </Label>
        <Input
          id="video-edit-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Introduction to GeM Portal"
          className="h-9 text-sm"
          maxLength={160}
          required
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="video-edit-desc" className="text-xs font-medium">
          Description <span className="text-muted-foreground text-[11px]">(Optional)</span>
        </Label>
        <Input
          id="video-edit-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Key takeaways or instructions for this lesson..."
          className="h-9 text-sm"
          maxLength={2000}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="video-edit-multiplier" className="text-xs font-medium">
          Max Watch Multiplier{" "}
          <span className="text-muted-foreground text-[11px]">(Optional · 1–10)</span>
        </Label>
        <Input
          id="video-edit-multiplier"
          type="number"
          min={1}
          max={10}
          step="0.5"
          value={multiplier}
          onChange={(e) => setMultiplier(e.target.value)}
          placeholder="Leave blank to use global default"
          className="h-9 text-sm font-mono"
        />
      </div>

      {isReady ? (
        <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none pt-1">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="h-4 w-4 rounded border-border accent-primary"
          />
          Published (visible to entitled students)
        </label>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          Visibility can be toggled once transcoding finishes ({video.status}).
        </p>
      )}

      <DialogFooter className="pt-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onClose}
          disabled={updateVideo.isPending}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={updateVideo.isPending}>
          {updateVideo.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
          ) : null}
          Save Changes
        </Button>
      </DialogFooter>
    </form>
  );
}
