"use client";

import { useState } from "react";
import { Plus, Pencil, Trash2, Layers, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useCategories,
  useCourseMutations,
  type CategoryItem,
} from "@/hooks/queries/use-courses";
import { toast } from "sonner";

interface CategoryManagerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CategoryManagerDialog({
  open,
  onOpenChange,
}: CategoryManagerDialogProps) {
  const { data: categories = [], isLoading } = useCategories();
  const { createCategory, updateCategory, deleteCategory } = useCourseMutations();

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryItem | null>(null);

  const isFormOpen = isCreating || Boolean(editingCategory);
  const isSaving = createCategory.isPending || updateCategory.isPending;

  const resetForm = () => {
    setName("");
    setSlug("");
    setDescription("");
    setIsCreating(false);
    setEditingCategory(null);
  };

  const startCreate = () => {
    setEditingCategory(null);
    setName("");
    setSlug("");
    setDescription("");
    setIsCreating(true);
  };

  const startEdit = (category: CategoryItem) => {
    setIsCreating(false);
    setEditingCategory(category);
    setName(category.name);
    setSlug(category.slug ?? "");
    setDescription(category.description ?? "");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      toast.error("Category name is required");
      return;
    }

    try {
      if (editingCategory) {
        const cleanSlug = slug
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "");
        if (!cleanSlug) {
          toast.error("Valid category slug is required");
          return;
        }
        await updateCategory.mutateAsync({
          categoryId: editingCategory._id,
          data: {
            name: cleanName,
            slug: cleanSlug,
            description: description.trim(),
          },
        });
      } else {
        await createCategory.mutateAsync({
          name: cleanName,
          description: description.trim() || undefined,
        });
      }
      resetForm();
    } catch {
      // Handled in mutation hook
    }
  };

  const handleDelete = async (category: CategoryItem) => {
    if (
      confirm(
        `Are you sure you want to delete category "${category.name}"?\nWarning: Any courses and videos under this category will also be deleted from storage.`
      )
    ) {
      try {
        await deleteCategory.mutateAsync(category._id);
        if (editingCategory?._id === category._id) {
          resetForm();
        }
      } catch {
        // Handled in mutation hook
      }
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) resetForm();
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="sm:max-w-[540px]">
        <DialogHeader>
          <div className="flex items-center justify-between pr-6">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-muted flex items-center justify-center text-muted-foreground">
                <Layers className="h-4 w-4" />
              </div>
              <div>
                <DialogTitle className="text-base font-semibold tracking-tight">
                  Manage Course Categories
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Create, edit, or remove curriculum categories.
                </DialogDescription>
              </div>
            </div>
            {!isFormOpen && (
              <Button
                size="sm"
                className="h-8 text-xs font-medium gap-1"
                onClick={startCreate}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Category
              </Button>
            )}
          </div>
        </DialogHeader>

        <div className="space-y-4 pt-2">
          {/* Create / Edit Category Form */}
          {isFormOpen && (
            <form onSubmit={handleSubmit} className="p-3.5 rounded-xl border border-border/80 bg-muted/40 space-y-3">
              <p className="text-xs font-medium text-foreground">
                {editingCategory ? `Editing "${editingCategory.name}"` : "New Category"}
              </p>

              <div className="space-y-1.5">
                <Label htmlFor="cat-name" className="text-xs font-medium">
                  Category Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="cat-name"
                  placeholder="e.g. GeM Services"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-8 text-xs bg-background"
                  maxLength={120}
                  required
                />
              </div>

              {editingCategory && (
                <div className="space-y-1.5">
                  <Label htmlFor="cat-slug" className="text-xs font-medium">
                    Slug <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="cat-slug"
                    placeholder="e.g. gem-services"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    className="h-8 text-xs bg-background font-mono"
                    maxLength={120}
                    required
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="cat-desc" className="text-xs font-medium">
                  Description <span className="text-muted-foreground text-[10px]">(Optional)</span>
                </Label>
                <Input
                  id="cat-desc"
                  placeholder="Brief description of courses in this category"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="h-8 text-xs bg-background"
                  maxLength={500}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={resetForm}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  className="h-7 text-xs"
                  disabled={isSaving}
                >
                  {isSaving ? (
                    <Loader2 className="h-3 w-3 animate-spin mr-1" />
                  ) : null}
                  {editingCategory ? "Save Changes" : "Save Category"}
                </Button>
              </div>
            </form>
          )}

          {/* Categories List */}
          <div className="max-h-[320px] overflow-y-auto space-y-2 pr-1">
            {isLoading ? (
              <p className="text-xs text-muted-foreground py-6 text-center">Loading categories…</p>
            ) : categories.length === 0 ? (
              <div className="text-center py-8 rounded-lg border border-dashed border-border/80 bg-muted/20">
                <p className="text-xs text-muted-foreground">No categories found.</p>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs mt-2"
                  onClick={startCreate}
                >
                  Create your first category
                </Button>
              </div>
            ) : (
              categories.map((cat) => (
                <div
                  key={cat._id}
                  className={`flex items-center justify-between gap-3 p-3 rounded-lg border bg-card/60 hover:border-border transition-colors ${
                    editingCategory?._id === cat._id ? "border-foreground/40" : "border-border/60"
                  }`}
                >
                  <div className="truncate">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-foreground">{cat.name}</span>
                      {cat.slug && (
                        <span className="text-[10px] text-muted-foreground font-mono">
                          /{cat.slug}
                        </span>
                      )}
                    </div>
                    {cat.description && (
                      <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                        {cat.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground transition-colors"
                      onClick={() => startEdit(cat)}
                      disabled={isSaving}
                      title="Edit category"
                      aria-label={`Edit category ${cat.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive transition-colors"
                      onClick={() => handleDelete(cat)}
                      disabled={deleteCategory.isPending}
                      title="Delete category"
                      aria-label={`Delete category ${cat.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
