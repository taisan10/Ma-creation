"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Loader2, Upload, Trash2 } from "lucide-react";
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
import {
  useCategories,
  useCatalogPlans,
  useCourseMutations,
  type CategoryItem,
  type CourseItem,
  type PlanItem,
} from "@/hooks/queries/use-courses";
import { CourseThumbnail } from "@/components/courses/course-thumbnail";
import {
  compressThumbnail,
  formatFileSize,
  type CompressedThumbnail,
} from "@/lib/image-compression";
import { toast } from "sonner";

interface CourseDialogProps {
  course?: CourseItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CourseDialog({ course, open, onOpenChange }: CourseDialogProps) {
  const isEdit = Boolean(course);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold tracking-tight">
            {isEdit ? "Edit Course" : "Create New Course"}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {isEdit
              ? "Update curriculum details, category, linked subscription plan, or publish visibility."
              : "Group lessons under a curriculum category and connect it to a paid plan for student access."}
          </DialogDescription>
        </DialogHeader>

        {open ? (
          <CourseForm
            key={course?._id ?? "new-course"}
            course={course}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CourseForm({
  course,
  onClose,
}: {
  course?: CourseItem | null;
  onClose: () => void;
}) {
  const isEdit = Boolean(course);
  const { data: categories = [], isLoading: loadingCats } = useCategories();
  const { data: plans = [], isLoading: loadingPlans } = useCatalogPlans();
  const {
    createCourse,
    updateCourse,
    uploadCourseThumbnail,
    deleteCourseThumbnail,
    createCategory,
  } = useCourseMutations();

  const initialCategoryId = course
    ? typeof course.category === "object"
      ? course.category?._id || ""
      : course.category || ""
    : "";
  const initialPlanId = course
    ? typeof course.plan === "object"
      ? course.plan?._id || ""
      : course.plan || ""
    : "";

  const [title, setTitle] = useState(course?.title ?? "");
  const [description, setDescription] = useState(course?.description ?? "");
  const [categoryId, setCategoryId] = useState(initialCategoryId);
  const [planId, setPlanId] = useState(initialPlanId);
  const [isActive, setIsActive] = useState(course ? Boolean(course.active) : true);

  // Thumbnail state (browser-compressed WebP before upload)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingThumb, setPendingThumb] = useState<CompressedThumbnail | null>(null);
  const [thumbPreviewUrl, setThumbPreviewUrl] = useState<string | null>(null);
  const [removeExistingThumb, setRemoveExistingThumb] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);

  useEffect(() => {
    return () => {
      if (thumbPreviewUrl) {
        URL.revokeObjectURL(thumbPreviewUrl);
      }
    };
  }, [thumbPreviewUrl]);

  // Quick inline category creator
  const [showAddCat, setShowAddCat] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatDesc, setNewCatDesc] = useState("");

  const isSaving =
    createCourse.isPending ||
    updateCourse.isPending ||
    uploadCourseThumbnail.isPending ||
    deleteCourseThumbnail.isPending;

  const displayedThumbUrl =
    thumbPreviewUrl ?? (!removeExistingThumb ? course?.thumbnailUrl ?? null : null);

  const handleSelectThumbnail = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    e.target.value = "";
    if (!rawFile) return;

    setIsCompressing(true);
    try {
      const result = await compressThumbnail(rawFile);
      const nextPreview = URL.createObjectURL(result.file);
      setPendingThumb(result);
      setThumbPreviewUrl(nextPreview);
      setRemoveExistingThumb(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to process thumbnail image");
    } finally {
      setIsCompressing(false);
    }
  };

  const handleRemoveThumbnail = () => {
    setPendingThumb(null);
    setThumbPreviewUrl(null);
    if (course?.thumbnailUrl) {
      setRemoveExistingThumb(true);
    }
  };

  const handleCreateCategory = async () => {
    if (!newCatName.trim()) {
      toast.error("Category name is required");
      return;
    }
    try {
      const slug = newCatName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");

      const res = await createCategory.mutateAsync({
        name: newCatName.trim(),
        slug,
        description: newCatDesc.trim() || undefined,
      });
      if (res.category?._id) {
        setCategoryId(res.category._id);
        setShowAddCat(false);
        setNewCatName("");
        setNewCatDesc("");
        toast.success(`Category "${res.category.name}" created and selected!`);
      }
    } catch {
      // Error handled by hook
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Course title is required");
      return;
    }
    if (!categoryId) {
      toast.error("Please select a category");
      return;
    }
    if (!planId) {
      toast.error("Please select a plan to unlock this course");
      return;
    }

    try {
      if (isEdit && course) {
        await updateCourse.mutateAsync({
          courseId: course._id,
          data: {
            title: title.trim(),
            description: description.trim(),
            category: categoryId,
            plan: planId,
            active: isActive,
          },
        });
        if (pendingThumb) {
          await uploadCourseThumbnail.mutateAsync({
            courseId: course._id,
            file: pendingThumb.file,
          });
        } else if (removeExistingThumb && course.thumbnailUrl) {
          await deleteCourseThumbnail.mutateAsync(course._id);
        }
      } else {
        const res = await createCourse.mutateAsync({
          title: title.trim(),
          description: description.trim() || undefined,
          category: categoryId,
          plan: planId,
          active: isActive,
        });
        if (pendingThumb && res.course?._id) {
          try {
            await uploadCourseThumbnail.mutateAsync({
              courseId: res.course._id,
              file: pendingThumb.file,
            });
          } catch {
            toast.warning("Course was created, but thumbnail upload failed. You can upload it from Edit.");
          }
        }
      }
      onClose();
    } catch {
      // Handled by hook
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pt-2">
      {/* Title */}
      <div className="space-y-1.5">
        <Label htmlFor="course-title" className="text-xs font-medium">
          Course Title <span className="text-destructive">*</span>
        </Label>
        <Input
          id="course-title"
          placeholder="e.g. Complete GeM Portal Bidding Masterclass"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="h-9 text-sm"
          maxLength={160}
          required
        />
      </div>

      {/* Description */}
      <div className="space-y-1.5">
        <Label htmlFor="course-desc" className="text-xs font-medium">
          Description <span className="text-muted-foreground text-[11px]">(Optional)</span>
        </Label>
        <Input
          id="course-desc"
          placeholder="Brief summary of what students will learn..."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="h-9 text-sm"
          maxLength={2000}
        />
      </div>

      {/* Category Selector with Quick Add */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="course-category" className="text-xs font-medium">
            Category <span className="text-destructive">*</span>
          </Label>
          <button
            type="button"
            onClick={() => setShowAddCat(!showAddCat)}
            className="text-[11px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition-colors"
          >
            <Plus className="h-3 w-3" />
            {showAddCat ? "Cancel new category" : "New category"}
          </button>
        </div>

        {showAddCat ? (
          <div className="rounded-lg border border-border/80 bg-muted/40 p-3 space-y-2">
            <Input
              placeholder="New category name (e.g. GeM Services)"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              className="h-8 text-xs bg-background"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => setShowAddCat(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-7 text-xs"
                onClick={handleCreateCategory}
                disabled={createCategory.isPending}
              >
                {createCategory.isPending ? (
                  <Loader2 className="h-3 w-3 animate-spin mr-1" />
                ) : null}
                Save Category
              </Button>
            </div>
          </div>
        ) : (
          <select
            id="course-category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            required
          >
            <option value="">Select a category...</option>
            {categories.map((cat: CategoryItem) => (
              <option key={cat._id} value={cat._id}>
                {cat.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Plan Selector */}
      <div className="space-y-1.5">
        <Label htmlFor="course-plan" className="text-xs font-medium">
          Linked Subscription Plan <span className="text-destructive">*</span>
        </Label>
        <select
          id="course-plan"
          value={planId}
          onChange={(e) => setPlanId(e.target.value)}
          className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          required
        >
          <option value="">Select plan that unlocks this course...</option>
          {plans.map((p: PlanItem) => (
            <option key={p._id} value={p._id}>
              {p.name} {p.price ? `(₹${p.price.toLocaleString("en-IN")})` : ""}
            </option>
          ))}
        </select>
        <p className="text-[11px] text-muted-foreground">
          Students who purchase this plan automatically unlock access to all lessons in this course.
        </p>
      </div>

      {/* Thumbnail Upload (16:9, browser-compressed WebP) */}
      <div className="space-y-1.5">
        <Label className="text-xs font-medium">
          Course Thumbnail <span className="text-muted-foreground text-[11px]">(Optional · 16:9)</span>
        </Label>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleSelectThumbnail}
          className="hidden"
        />
        <div className="flex items-center gap-3 rounded-lg border border-border/80 bg-muted/20 p-2.5">
          <CourseThumbnail
            src={displayedThumbUrl}
            alt={title || "Course thumbnail"}
            className="h-14 w-24 rounded-md"
            iconClassName="h-4 w-4"
          />
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs gap-1.5"
                onClick={() => fileInputRef.current?.click()}
                disabled={isCompressing || isSaving}
              >
                {isCompressing ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Optimizing…
                  </>
                ) : (
                  <>
                    <Upload className="h-3 w-3" />
                    {displayedThumbUrl ? "Change image" : "Upload image"}
                  </>
                )}
              </Button>
              {displayedThumbUrl && !isCompressing && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs gap-1 text-muted-foreground hover:text-destructive px-2"
                  onClick={handleRemoveThumbnail}
                  disabled={isSaving}
                >
                  <Trash2 className="h-3 w-3" />
                  Remove
                </Button>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground truncate">
              {pendingThumb
                ? `Ready: ${formatFileSize(pendingThumb.originalBytes)} → ${formatFileSize(pendingThumb.compressedBytes)} (${pendingThumb.width}×${pendingThumb.height})`
                : "JPEG, PNG, or WebP. Auto-resized & compressed to < 2 MB."}
            </p>
          </div>
        </div>
      </div>

      {/* Active Status Checkbox */}
      <div className="flex items-center gap-2 pt-1">
        <input
          type="checkbox"
          id="course-active"
          checked={isActive}
          onChange={(e) => setIsActive(e.target.checked)}
          className="h-4 w-4 rounded border-border text-foreground accent-foreground"
        />
        <Label htmlFor="course-active" className="text-xs cursor-pointer">
          {isEdit
            ? "Published (visible to entitled students)"
            : "Publish immediately (visible to entitled students)"}
        </Label>
      </div>

      <DialogFooter className="pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          className="h-9 text-xs"
          disabled={isSaving}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          className="h-9 text-xs font-medium"
          disabled={isSaving || isCompressing || loadingCats || loadingPlans}
        >
          {isSaving ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
              {isEdit ? "Saving..." : "Creating..."}
            </>
          ) : isEdit ? (
            "Save Changes"
          ) : (
            "Create Course"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
