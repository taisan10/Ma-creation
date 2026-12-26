"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { adminKeys } from "@/lib/query-keys";
import { toast } from "sonner";

export interface CategoryItem {
  _id: string;
  name: string;
  slug?: string;
  description?: string;
  order?: number;
  active?: boolean;
  createdAt?: string;
}

export interface PlanItem {
  _id: string;
  name: string;
  price?: number;
  billing?: string;
  duration?: string;
}

export interface CourseItem {
  _id: string;
  title: string;
  description?: string;
  category: CategoryItem | string;
  plan: PlanItem | string;
  active: boolean;
  order?: number;
  thumbnailUrl?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface VideoItem {
  _id: string;
  course: string;
  title: string;
  description?: string;
  order: number;
  durationSeconds: number;
  status: "PENDING" | "UPLOADING" | "QUEUED" | "PROCESSING" | "READY" | "FAILED";
  processingProgress: number;
  errorMessage?: string | null;
  fileSizeBytes?: number;
  maxWatchMultiplier?: number | null;
  isHlsReady?: boolean;
  hlsDirectory?: string;
  hlsManifestKey?: string;
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

interface CoursesApiResponse {
  success: boolean;
  courses: CourseItem[];
}

interface CategoriesApiResponse {
  success: boolean;
  categories: CategoryItem[];
}

interface PlansApiResponse {
  success: boolean;
  plans: PlanItem[];
}

interface VideosApiResponse {
  success: boolean;
  videos: VideoItem[];
}

/**
 * Fetch all Courses for Admin DataTable
 */
export function useCourses() {
  return useQuery({
    queryKey: adminKeys.courses(),
    queryFn: async () => {
      const res = await api<CoursesApiResponse>("/admin/lms/courses");
      return res.courses || [];
    },
    staleTime: 30_000,
  });
}

/**
 * Fetch all Categories for Course assignment
 */
export function useCategories() {
  return useQuery({
    queryKey: adminKeys.categories(),
    queryFn: async () => {
      const res = await api<CategoriesApiResponse>("/admin/lms/categories");
      return res.categories || [];
    },
    staleTime: 60_000,
  });
}

/**
 * Fetch all Plans for Course entitlement mapping
 */
export function useCatalogPlans() {
  return useQuery({
    queryKey: adminKeys.catalog("plans"),
    queryFn: async () => {
      const res = await api<PlansApiResponse>("/catalog/plans");
      return res.plans || [];
    },
    staleTime: 60_000,
  });
}

/**
 * Fetch Video Lessons for a specific Course.
 * Smart Polling: Polls every 3s ONLY when a video is PROCESSING or QUEUED.
 */
export function useCourseVideos(courseId?: string | null) {
  return useQuery({
    queryKey: adminKeys.videos(courseId || undefined),
    queryFn: async () => {
      if (!courseId) return [];
      const res = await api<VideosApiResponse>(`/admin/lms/videos?courseId=${encodeURIComponent(courseId)}`);
      return res.videos || [];
    },
    enabled: Boolean(courseId),
    refetchInterval: (query) => {
      const videos = query.state.data;
      if (!Array.isArray(videos)) return false;
      const isWorking = videos.some(
        (v) => v.status === "PROCESSING" || v.status === "QUEUED" || v.status === "UPLOADING"
      );
      return isWorking ? 3000 : false;
    },
  });
}

/**
 * Course and Video Actions (Create, Update, Reorder, Delete)
 */
export function useCourseMutations() {
  const queryClient = useQueryClient();

  const createCourse = useMutation({
    mutationFn: async (data: {
      title: string;
      description?: string;
      category: string;
      plan: string;
      active?: boolean;
    }) => {
      return await api<{ success: boolean; course: CourseItem }>("/admin/lms/courses", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    onSuccess: () => {
      toast.success("Course created successfully");
      queryClient.invalidateQueries({ queryKey: adminKeys.courses() });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to create course");
    },
  });

  const updateCourse = useMutation({
    mutationFn: async ({
      courseId,
      data,
    }: {
      courseId: string;
      data: Partial<{
        title: string;
        description: string;
        category: string;
        plan: string;
        order: number;
        active: boolean;
      }>;
    }) => {
      return await api<{ success: boolean; course: CourseItem }>(`/admin/lms/courses/${courseId}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      });
    },
    onMutate: async ({ courseId, data }) => {
      await queryClient.cancelQueries({ queryKey: adminKeys.courses() });
      const previous = queryClient.getQueryData<CourseItem[]>(adminKeys.courses());
      if (previous && typeof data.active === "boolean") {
        queryClient.setQueryData<CourseItem[]>(
          adminKeys.courses(),
          previous.map((c) => (c._id === courseId ? { ...c, active: data.active! } : c)),
        );
      }
      return { previous };
    },
    onSuccess: (res, variables) => {
      if (!res?.course) {
        queryClient.invalidateQueries({ queryKey: adminKeys.courses() });
        toast.success("Course updated successfully");
        return;
      }
      queryClient.setQueryData<CourseItem[]>(adminKeys.courses(), (old) =>
        old ? old.map((c) => (c?._id === variables.courseId ? res.course : c)) : old,
      );
      const keys = Object.keys(variables.data);
      if (keys.length === 1 && keys[0] === "active") {
        toast.success(res.course.active ? "Course published" : "Course moved to Draft");
      } else {
        toast.success("Course updated successfully");
      }
    },
    onError: (err: Error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(adminKeys.courses(), context.previous);
      }
      toast.error(err.message || "Failed to update course");
    },
  });

  const reorderVideos = useMutation({
    mutationFn: async ({
      courseId,
      orderedIds,
    }: {
      courseId: string;
      orderedIds: string[];
    }) => {
      return await api<{ success: boolean; videos: VideoItem[] }>(
        `/admin/lms/courses/${courseId}/videos/reorder`,
        {
          method: "PATCH",
          body: JSON.stringify({ orderedIds }),
        },
      );
    },
    onMutate: async ({ courseId, orderedIds }) => {
      const key = adminKeys.videos(courseId);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<VideoItem[]>(key);
      if (previous) {
        const videoMap = new Map(previous.map((v) => [v._id, v]));
        const next = orderedIds
          .map((id, idx) => {
            const item = videoMap.get(id);
            return item ? { ...item, order: idx } : null;
          })
          .filter((item): item is VideoItem => item !== null);
        if (next.length === previous.length) {
          queryClient.setQueryData<VideoItem[]>(key, next);
        }
      }
      return { previous, key };
    },
    onSuccess: (res, variables) => {
      queryClient.setQueryData<VideoItem[]>(adminKeys.videos(variables.courseId), res.videos);
      toast.success("Lesson order updated");
    },
    onError: (err: Error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(context.key, context.previous);
      }
      toast.error(err.message || "Failed to reorder lessons");
    },
  });

  const deleteCourse = useMutation({
    mutationFn: async (courseId: string) => {
      return await api<{ success: boolean }>(`/admin/lms/courses/${courseId}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      toast.success("Course deleted successfully");
      queryClient.invalidateQueries({ queryKey: adminKeys.courses() });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to delete course");
    },
  });

  const createCategory = useMutation({
    mutationFn: async (data: { name: string; slug?: string; description?: string }) => {
      const slug =
        data.slug ||
        data.name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "");
      return await api<{ success: boolean; category: CategoryItem }>("/admin/lms/categories", {
        method: "POST",
        body: JSON.stringify({ ...data, slug }),
      });
    },
    onSuccess: () => {
      toast.success("Category created successfully");
      queryClient.invalidateQueries({ queryKey: adminKeys.categories() });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to create category");
    },
  });

  const updateCategory = useMutation({
    mutationFn: async ({
      categoryId,
      data,
    }: {
      categoryId: string;
      data: Partial<{
        name: string;
        slug: string;
        description: string;
        order: number;
        active: boolean;
      }>;
    }) => {
      return await api<{ success: boolean; category: CategoryItem }>(
        `/admin/lms/categories/${categoryId}`,
        {
          method: "PATCH",
          body: JSON.stringify(data),
        },
      );
    },
    onSuccess: (res, variables) => {
      queryClient.setQueryData<CategoryItem[]>(adminKeys.categories(), (old) =>
        old ? old.map((c) => (c._id === variables.categoryId ? res.category : c)) : old,
      );
      toast.success("Category updated successfully");
      queryClient.invalidateQueries({ queryKey: adminKeys.courses() });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to update category");
    },
  });

  const deleteCategory = useMutation({
    mutationFn: async (categoryId: string) => {
      return await api<{ success: boolean }>(`/admin/lms/categories/${categoryId}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      toast.success("Category deleted successfully");
      queryClient.invalidateQueries({ queryKey: adminKeys.categories() });
      queryClient.invalidateQueries({ queryKey: adminKeys.courses() });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to delete category");
    },
  });

  const updateVideo = useMutation({
    mutationFn: async ({
      videoId,
      data,
    }: {
      videoId: string;
      courseId: string;
      data: Partial<{
        title: string;
        description: string;
        order: number;
        maxWatchMultiplier: number | null;
        active: boolean;
      }>;
    }) => {
      return await api<{ success: boolean; video: VideoItem }>(
        `/admin/lms/videos/${videoId}`,
        {
          method: "PATCH",
          body: JSON.stringify(data),
        },
      );
    },
    onSuccess: (res, variables) => {
      queryClient.setQueryData<VideoItem[]>(adminKeys.videos(variables.courseId), (old) =>
        old ? old.map((v) => (v._id === variables.videoId ? res.video : v)) : old,
      );
      toast.success("Lesson updated successfully");
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to update lesson");
    },
  });

  const deleteVideo = useMutation({
    mutationFn: async ({ videoId }: { videoId: string; courseId: string }) => {
      return await api<{ success: boolean }>(`/admin/lms/videos/${videoId}`, {
        method: "DELETE",
      });
    },
    onSuccess: (_, variables) => {
      toast.success("Video lesson deleted successfully");
      queryClient.invalidateQueries({ queryKey: adminKeys.videos(variables.courseId) });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to delete video lesson");
    },
  });

  const uploadCourseThumbnail = useMutation({
    mutationFn: async ({ courseId, file }: { courseId: string; file: File }) => {
      const formData = new FormData();
      formData.append("thumbnail", file, file.name);
      return await api<{ success: boolean; _id: string; thumbnailUrl: string | null }>(
        `/admin/lms/courses/${courseId}/thumbnail`,
        {
          method: "POST",
          body: formData,
        },
      );
    },
    onSuccess: (res, variables) => {
      queryClient.setQueryData<CourseItem[]>(adminKeys.courses(), (old) =>
        old
          ? old.map((c) =>
              c._id === variables.courseId ? { ...c, thumbnailUrl: res.thumbnailUrl } : c,
            )
          : old,
      );
      toast.success("Course thumbnail updated");
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to upload course thumbnail");
    },
  });

  const deleteCourseThumbnail = useMutation({
    mutationFn: async (courseId: string) => {
      return await api<{ success: boolean; _id: string; thumbnailUrl: null }>(
        `/admin/lms/courses/${courseId}/thumbnail`,
        {
          method: "DELETE",
        },
      );
    },
    onSuccess: (res, courseId) => {
      queryClient.setQueryData<CourseItem[]>(adminKeys.courses(), (old) =>
        old
          ? old.map((c) =>
              c._id === courseId ? { ...c, thumbnailUrl: res.thumbnailUrl } : c,
            )
          : old,
      );
      toast.success("Course thumbnail removed");
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to remove course thumbnail");
    },
  });

  return {
    createCourse,
    updateCourse,
    uploadCourseThumbnail,
    deleteCourseThumbnail,
    reorderVideos,
    deleteCourse,
    createCategory,
    updateCategory,
    deleteCategory,
    updateVideo,
    deleteVideo,
  };
}
