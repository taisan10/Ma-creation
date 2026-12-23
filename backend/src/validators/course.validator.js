import { z } from 'zod'

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/

export const objectIdParamSchema = z.object({
  id: z.string().regex(OBJECT_ID_REGEX, 'Invalid ID format'),
})

export const courseIdParamSchema = z.object({
  courseId: z.string().regex(OBJECT_ID_REGEX, 'Invalid course ID format'),
})

export const createCategorySchema = z.object({
  name: z.string().min(1, 'Category name is required').max(100),
  slug: z.string().min(1, 'Slug is required').max(120),
  description: z.string().max(500).optional(),
  order: z.number().int().min(0).optional(),
})

export const createCourseSchema = z.object({
  category: z.string().regex(OBJECT_ID_REGEX, 'Invalid category ID'),
  plan: z.string().regex(OBJECT_ID_REGEX, 'Invalid plan ID'),
  title: z.string().min(1, 'Course title is required').max(160),
  description: z.string().max(2000).optional(),
  thumbnailUrl: z.string().max(500).optional(),
  order: z.number().int().min(0).optional(),
  active: z.boolean().optional(),
})

export const updateCourseSchema = z
  .object({
    category: z.string().regex(OBJECT_ID_REGEX, 'Invalid category ID').optional(),
    plan: z.string().regex(OBJECT_ID_REGEX, 'Invalid plan ID').optional(),
    title: z.string().trim().min(1, 'Course title cannot be empty').max(160).optional(),
    description: z.string().max(2000).optional(),
    thumbnailUrl: z.string().max(500).optional(),
    order: z.number().int().min(0).optional(),
    active: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  })

export const reorderVideosSchema = z.object({
  orderedIds: z
    .array(z.string().regex(OBJECT_ID_REGEX, 'Invalid video ID format'))
    .min(1, 'orderedIds must contain at least one video ID')
    .max(500, 'Cannot reorder more than 500 videos at once')
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'orderedIds must not contain duplicate video IDs',
    }),
})

export const createVideoMetaSchema = z.object({
  course: z.string().regex(OBJECT_ID_REGEX, 'Invalid course ID'),
  title: z.string().min(1, 'Video title is required').max(200),
  description: z.string().max(2000).optional(),
  order: z.number().int().min(0).optional(),
  durationSeconds: z.number().min(0).optional(),
  maxWatchMultiplier: z.number().min(1).max(10).optional(),
})


const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const isSafeThumbnailUrl = (val) =>
  val === '' || /^https?:\/\//i.test(val) || /^\/(?!\/)/.test(val)

export const updateCategorySchema = z
  .object({
    name: z.string().trim().min(1, 'Category name cannot be empty').max(120).optional(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(1, 'Slug cannot be empty')
      .max(120)
      .regex(SLUG_REGEX, 'Slug must use lowercase letters, numbers, and hyphens only')
      .optional(),
    description: z.string().max(500).optional(),
    order: z.number().int().min(0).optional(),
    active: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  })

export const updateVideoMetaSchema = z
  .object({
    title: z.string().trim().min(1, 'Video title cannot be empty').max(160).optional(),
    description: z.string().max(2000).optional(),
    thumbnailUrl: z
      .string()
      .max(500)
      .refine(isSafeThumbnailUrl, 'Thumbnail URL must be http(s) or a relative path')
      .optional(),
    order: z.number().int().min(0).optional(),
    maxWatchMultiplier: z.number().min(1).max(10).nullable().optional(),
    active: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  })