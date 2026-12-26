export const swaggerSpec = {
  openapi: "3.0.0",
  info: {
    title: "MA Creation LMS & Services API",
    version: "1.1.0",
    description: `API Documentation for **MA Creation LMS & Services**.

### Mobile / Flutter Developer Notes:
* **Base URL:** Use \`https://<domain>/api\` (or \`http://localhost:5000/api\` locally).
* **Mobile Platform Header:** Send \`x-client-platform: MOBILE_ANDROID\` (or \`MOBILE_IOS\`) on \`/auth/login\`, \`/auth/refresh\`, and \`/auth/logout\` so the backend returns/reads \`refreshToken\` in JSON body (instead of an HttpOnly cookie). Web clients send \`WEB\`.
* **Authorization:** Pass the JWT access token as \`Authorization: Bearer <accessToken>\`.
* **Course Thumbnails:** Stored in the public read-only bucket (\`ma-public-assets\`). API returns \`thumbnailUrl\` (e.g. \`/media/courses/<courseId>/thumbnail/<uuid>.webp\` locally, or full \`https://api.<domain>/media/...\` in production) or \`null\`. Render directly with \`Image.network\` / \`<img>\` (no auth header required). Videos do **not** have thumbnails.`,
  },
  servers: [
    {
      url: "/api",
      description: "API Base Path (/api)",
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "Enter your Bearer token: Bearer <token>",
      },
      clientPlatform: {
        type: "apiKey",
        in: "header",
        name: "x-client-platform",
        description:
          "Default: 'MOBILE_ANDROID'. Send 'MOBILE_ANDROID' or 'MOBILE_IOS' to receive refreshToken in JSON body, or send 'WEB' for HttpOnly cookie auth.",
      },
    },
    parameters: {
      ObjectIdParam: {
        in: "path",
        name: "id",
        required: true,
        schema: { type: "string", pattern: "^[0-9a-fA-F]{24}$" },
        description: "MongoDB ObjectId (24 hex chars)",
      },
      CourseIdParam: {
        in: "path",
        name: "courseId",
        required: true,
        schema: { type: "string", pattern: "^[0-9a-fA-F]{24}$" },
        description: "MongoDB ObjectId of the course",
      },
      VideoIdParam: {
        in: "path",
        name: "videoId",
        required: true,
        schema: { type: "string", pattern: "^[0-9a-fA-F]{24}$" },
        description: "MongoDB ObjectId of the video",
      },
      ClientPlatformHeader: {
        in: "header",
        name: "x-client-platform",
        schema: {
          type: "string",
          enum: ["WEB", "MOBILE_ANDROID", "MOBILE_IOS"],
          default: "MOBILE_ANDROID",
        },
        description: "Default 'MOBILE_ANDROID'. Pass 'WEB' for HttpOnly cookie flow.",
      },
    },
    schemas: {
      ErrorResponse: {
        type: "object",
        properties: {
          success: { type: "boolean", example: false },
          code: { type: "string", example: "VALIDATION_ERROR" },
          message: { type: "string", example: "Error description" },
        },
      },
      RegisterRequest: {
        type: "object",
        required: ["name", "email", "password", "phone"],
        properties: {
          name: { type: "string", example: "Rahul Sharma" },
          email: { type: "string", format: "email", example: "rahul@example.com" },
          password: { type: "string", minLength: 8, example: "Password@123" },
          phone: { type: "string", example: "9876543210" },
          company: { type: "string", example: "ABC Tech" },
          interest: { type: "string", example: "Flutter Development" },
        },
      },
      RegisterPendingResponse: {
        type: "object",
        properties: {
          success: { type: "boolean", example: true },
          requiresVerification: { type: "boolean", example: true },
          email: { type: "string", example: "rahul@example.com" },
          expiresInMinutes: { type: "number", example: 10 },
          message: { type: "string", example: "Verification code sent to your email." },
        },
      },
      VerifyEmailRequest: {
        type: "object",
        required: ["email", "otp"],
        properties: {
          email: { type: "string", format: "email", example: "rahul@example.com" },
          otp: { type: "string", example: "482913" },
        },
      },
      ResendVerificationRequest: {
        type: "object",
        required: ["email"],
        properties: {
          email: { type: "string", format: "email", example: "rahul@example.com" },
        },
      },
      ForgotPasswordRequest: {
        type: "object",
        required: ["email"],
        properties: {
          email: { type: "string", format: "email", example: "rahul@example.com" },
        },
      },
      ResetPasswordRequest: {
        type: "object",
        required: ["email", "otp", "newPassword"],
        properties: {
          email: { type: "string", format: "email", example: "rahul@example.com" },
          otp: { type: "string", example: "482913" },
          newPassword: { type: "string", minLength: 8, example: "NewPass@123" },
        },
      },
      LoginRequest: {
        type: "object",
        required: ["email", "password"],
        properties: {
          email: { type: "string", format: "email", example: "rahul@example.com" },
          password: { type: "string", example: "Password@123" },
        },
      },
      AuthResponse: {
        type: "object",
        properties: {
          success: { type: "boolean", example: true },
          token: { type: "string", description: "JWT Access Token" },
          accessToken: { type: "string", description: "Same as token" },
          refreshToken: {
            type: "string",
            description: "Returned in body when x-client-platform is MOBILE_ANDROID or MOBILE_IOS",
          },
          user: {
            type: "object",
            properties: {
              id: { type: "string" },
              name: { type: "string" },
              email: { type: "string" },
              role: { type: "string", enum: ["customer", "admin"] },
              phone: { type: "string" },
            },
          },
        },
      },
      OrderRequest: {
        type: "object",
        required: ["planId"],
        properties: {
          planId: { type: "string", example: "66f1234567890abcdef12345" },
          name: { type: "string", minLength: 2, maxLength: 80, example: "Rahul Sharma" },
          email: { type: "string", format: "email", example: "rahul@example.com" },
          phone: { type: "string", maxLength: 20, nullable: true, example: "9876543210" },
          company: { type: "string", maxLength: 120, nullable: true, example: "Freelancer" },
        },
      },
      LeadRequest: {
        type: "object",
        required: ["phone", "type"],
        properties: {
          type: { type: "string", enum: ["demo", "callback"], example: "demo" },
          name: { type: "string", example: "Rahul Sharma" },
          email: { type: "string", example: "rahul@example.com" },
          phone: { type: "string", example: "9876543210" },
          message: { type: "string", example: "Interested in course details" },
        },
      },
      RefundRequest: {
        type: "object",
        required: ["paymentId", "reason"],
        properties: {
          paymentId: { type: "string", example: "66f1234567890abcdef12345" },
          reason: {
            type: "string",
            minLength: 5,
            maxLength: 500,
            example: "Course schedule conflicts with examinations",
          },
        },
      },
      AdminRefundResolveRequest: {
        type: "object",
        properties: {
          adminNotes: {
            type: "string",
            maxLength: 500,
            example: "Internal note for audit trail",
          },
          resolutionMessage: {
            type: "string",
            maxLength: 500,
            example: "Refund approved and initiated via Razorpay.",
          },
        },
      },
      AdminIncidentActionRequest: {
        type: "object",
        properties: {
          adminNotes: { type: "string", maxLength: 500, example: "Verified incident details" },
        },
      },
      CategoryCreateRequest: {
        type: "object",
        required: ["name", "slug"],
        properties: {
          name: { type: "string", maxLength: 100, example: "GeM Services" },
          slug: { type: "string", maxLength: 120, example: "gem-services" },
          description: { type: "string", maxLength: 500 },
          order: { type: "integer", minimum: 0 },
        },
      },
      CategoryUpdateRequest: {
        type: "object",
        properties: {
          name: { type: "string", maxLength: 120 },
          slug: { type: "string", maxLength: 120, pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$" },
          description: { type: "string", maxLength: 500 },
          order: { type: "integer", minimum: 0 },
          active: { type: "boolean" },
        },
      },
      CourseCreateRequest: {
        type: "object",
        required: ["category", "plan", "title"],
        properties: {
          category: { type: "string", pattern: "^[0-9a-fA-F]{24}$" },
          plan: { type: "string", pattern: "^[0-9a-fA-F]{24}$" },
          title: { type: "string", maxLength: 160, example: "GeM Portal Mastery" },
          description: { type: "string", maxLength: 2000 },
          order: { type: "integer", minimum: 0 },
          active: { type: "boolean", default: true },
        },
      },
      CourseUpdateRequest: {
        type: "object",
        properties: {
          category: { type: "string", pattern: "^[0-9a-fA-F]{24}$" },
          plan: { type: "string", pattern: "^[0-9a-fA-F]{24}$" },
          title: { type: "string", maxLength: 160 },
          description: { type: "string", maxLength: 2000 },
          order: { type: "integer", minimum: 0 },
          active: { type: "boolean" },
        },
      },
      CourseResponse: {
        type: "object",
        properties: {
          _id: { type: "string" },
          title: { type: "string" },
          description: { type: "string" },
          category: { type: "object" },
          plan: { type: "object" },
          order: { type: "integer" },
          active: { type: "boolean" },
          thumbnailUrl: {
            type: "string",
            nullable: true,
            example: "/media/courses/66f123.../thumbnail/9b1deb4d-...webp",
            description: "Public read-only thumbnail URL (null if not uploaded). Internal thumbnailKey is never exposed.",
          },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      ThumbnailUpdateResponse: {
        type: "object",
        properties: {
          success: { type: "boolean", example: true },
          _id: { type: "string", example: "66f1234567890abcdef12345" },
          thumbnailUrl: {
            type: "string",
            nullable: true,
            example: "/media/courses/66f1234567890abcdef12345/thumbnail/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d.webp",
          },
        },
      },
      VideoMetaCreateRequest: {
        type: "object",
        required: ["course", "title"],
        properties: {
          course: { type: "string", pattern: "^[0-9a-fA-F]{24}$" },
          title: { type: "string", maxLength: 200, example: "Lesson 1: Introduction" },
          description: { type: "string", maxLength: 2000 },
          order: { type: "integer", minimum: 0 },
          durationSeconds: { type: "number", minimum: 0 },
          maxWatchMultiplier: { type: "number", minimum: 1, maximum: 10 },
        },
      },
      VideoMetaUpdateRequest: {
        type: "object",
        properties: {
          title: { type: "string", maxLength: 160 },
          description: { type: "string", maxLength: 2000 },
          order: { type: "integer", minimum: 0 },
          maxWatchMultiplier: { type: "number", minimum: 1, maximum: 10, nullable: true },
          active: { type: "boolean", description: "Can only be set to true when status is READY" },
        },
      },
      ReorderVideosRequest: {
        type: "object",
        required: ["orderedIds"],
        properties: {
          orderedIds: {
            type: "array",
            minItems: 1,
            maxItems: 500,
            items: { type: "string", pattern: "^[0-9a-fA-F]{24}$" },
          },
        },
      },
      BookUpdateRequest: {
        type: "object",
        properties: {
          title: { type: "string", maxLength: 180 },
          description: { type: "string", maxLength: 2000 },
          coverImageUrl: { type: "string", maxLength: 500 },
          active: { type: "boolean" },
        },
      },
    },
  },
  paths: {
    /* ─── System Health ─── */
    "/health": {
      get: {
        tags: ["System Health"],
        summary: "Check API, Database, Redis & MinIO Health",
        responses: {
          200: {
            description: "All core services healthy",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    status: { type: "string", enum: ["ok", "degraded"], example: "ok" },
                    service: { type: "string", example: "ma-creation-api" },
                    checks: {
                      type: "object",
                      properties: {
                        database: { type: "boolean", example: true },
                        redis: { type: "boolean", example: true },
                        minio: { type: "boolean", example: true },
                      },
                    },
                  },
                },
              },
            },
          },
          503: { description: "One or more dependencies degraded" },
        },
      },
    },

    /* ─── Authentication ─── */
    "/auth/register": {
      post: {
        tags: ["Authentication"],
        summary: "Register new student/user (sends 6-digit OTP)",
        description:
          "TODO (post-launch anti-enumeration): Currently returns 409 when a verified/admin email already exists. Planned update: return generic 201 message once Web/Flutter signup UI is updated to match.",
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/RegisterRequest" } },
          },
        },
        responses: {
          201: {
            description: "Account created; OTP sent to email",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/RegisterPendingResponse" } },
            },
          },
          409: { description: "Verified/admin email already exists" },
        },
      },
    },
    "/auth/verify-email": {
      post: {
        tags: ["Authentication"],
        summary: "Verify email using 6-digit OTP",
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/VerifyEmailRequest" } },
          },
        },
        responses: {
          200: { description: "Email verified successfully" },
          400: { description: "Invalid, expired, or max-attempts OTP" },
        },
      },
    },
    "/auth/resend-verification": {
      post: {
        tags: ["Authentication"],
        summary: "Resend verification OTP (60s -> 5m cooldown, max 3/day)",
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/ResendVerificationRequest" } },
          },
        },
        responses: {
          200: { description: "Generic anti-enumeration response" },
          429: { description: "Cooldown active or 24h limit reached" },
        },
      },
    },
    "/auth/forgot-password": {
      post: {
        tags: ["Authentication"],
        summary: "Request 6-digit password reset OTP (60s -> 5m cooldown, max 3/day)",
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/ForgotPasswordRequest" } },
          },
        },
        responses: {
          200: { description: "Generic anti-enumeration response" },
          429: { description: "Cooldown active or 24h limit reached" },
        },
      },
    },
    "/auth/reset-password": {
      post: {
        tags: ["Authentication"],
        summary: "Verify reset OTP and set a new password",
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/ResetPasswordRequest" } },
          },
        },
        responses: {
          200: { description: "Password reset successfully" },
          400: { description: "Invalid/expired/max-attempts OTP" },
        },
      },
    },
    "/auth/login": {
      post: {
        tags: ["Authentication"],
        summary: "User Login",
        description:
          "Pass `x-client-platform: MOBILE_ANDROID` or `MOBILE_IOS` so Flutter receives `refreshToken` in JSON body.",
        parameters: [{ $ref: "#/components/parameters/ClientPlatformHeader" }],
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/LoginRequest" } },
          },
        },
        responses: {
          200: {
            description: "Login successful",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/AuthResponse" } },
            },
          },
          401: {
            description: "Invalid credentials",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } },
            },
          },
          403: {
            description: "Email not verified yet (code: EMAIL_NOT_VERIFIED)",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } },
            },
          },
        },
      },
    },
    "/auth/refresh": {
      post: {
        tags: ["Authentication"],
        summary: "Refresh Access Token",
        description:
          "Mobile clients pass `refreshToken` in request body with `x-client-platform: MOBILE_ANDROID` or `MOBILE_IOS`. Web sends HttpOnly cookie + `x-refresh-token: 1`.",
        parameters: [{ $ref: "#/components/parameters/ClientPlatformHeader" }],
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  refreshToken: { type: "string", example: "eyJhbGciOi..." },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: "New access token generated",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/AuthResponse" } },
            },
          },
          401: { description: "Invalid, expired, or replaced session (SESSION_REPLACED)" },
        },
      },
    },
    "/auth/me": {
      get: {
        tags: ["Authentication"],
        summary: "Get current logged-in user profile",
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: "Current profile",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    user: { type: "object" },
                  },
                },
              },
            },
          },
          401: { description: "Unauthorized" },
        },
      },
    },
    "/auth/change-password": {
      post: {
        tags: ["Authentication"],
        summary: "Change user password",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["currentPassword", "newPassword"],
                properties: {
                  currentPassword: { type: "string", example: "OldPass@123" },
                  newPassword: { type: "string", minLength: 8, example: "NewPass@123" },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "Password changed successfully" },
        },
      },
    },
    "/auth/logout": {
      post: {
        tags: ["Authentication"],
        summary: "Logout current session",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ClientPlatformHeader" }],
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { refreshToken: { type: "string" } },
              },
            },
          },
        },
        responses: {
          200: { description: "Logged out" },
        },
      },
    },
    "/auth/logout-all": {
      post: {
        tags: ["Authentication"],
        summary: "Revoke all active sessions across all devices",
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: "All sessions revoked" },
          401: { description: "Unauthorized" },
        },
      },
    },

    /* ─── Public Content & Catalog ─── */
    "/catalog/plans": {
      get: {
        tags: ["Catalog & Plans"],
        summary: "List all active course and subscription plans",
        responses: {
          200: {
            description: "List of plans",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    plans: { type: "array", items: { type: "object" } },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/catalog/services": {
      get: {
        tags: ["Catalog & Plans"],
        summary: "List all active services",
        responses: {
          200: {
            description: "List of services",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    services: { type: "array", items: { type: "object" } },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/public/pages/{slug}": {
      get: {
        tags: ["Public CMS"],
        summary: "Get published CMS page by slug",
        parameters: [{ in: "path", name: "slug", required: true, schema: { type: "string" } }],
        responses: {
          200: { description: "Page content" },
          404: { description: "Page not found" },
        },
      },
    },
    "/public/faqs": {
      get: {
        tags: ["Public CMS"],
        summary: "List published FAQs",
        responses: { 200: { description: "List of FAQs" } },
      },
    },
    "/public/partners": {
      get: {
        tags: ["Public CMS"],
        summary: "List active partners",
        responses: { 200: { description: "List of partners" } },
      },
    },
    "/public/settings/{key}": {
      get: {
        tags: ["Public CMS"],
        summary: "Get public site setting by key",
        parameters: [{ in: "path", name: "key", required: true, schema: { type: "string" } }],
        responses: { 200: { description: "Setting value" } },
      },
    },
    "/public/events": {
      get: {
        tags: ["Public CMS"],
        summary: "Server-Sent Events (SSE) stream for live public updates",
        responses: {
          200: {
            description: "SSE event stream",
            content: { "text/event-stream": {} },
          },
        },
      },
    },
    "/public/books": {
      get: {
        tags: ["Books (Public)"],
        summary: "Get currently active public GeM book metadata",
        responses: { 200: { description: "Public book object (or null)" } },
      },
    },
    "/public/books/{id}/read": {
      get: {
        tags: ["Books (Public)"],
        summary: "Stream book PDF inline for reading",
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        responses: {
          200: { description: "PDF inline stream", content: { "application/pdf": {} } },
          404: { description: "Book not found" },
        },
      },
    },
    "/public/books/{id}/download": {
      get: {
        tags: ["Books (Public)"],
        summary: "Download book PDF (increments download counter)",
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        responses: {
          200: { description: "PDF attachment download", content: { "application/pdf": {} } },
          404: { description: "Book not found" },
        },
      },
    },

    /* ─── Student Courses & Streaming ─── */
    "/courses/mine": {
      get: {
        tags: ["Courses & LMS"],
        summary: "List all purchased/enrolled courses grouped by category",
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: "User enrolled courses categorized. Each course includes `thumbnailUrl` (public URL or null).",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    categories: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          category: { type: "object" },
                          courses: {
                            type: "array",
                            items: {
                              type: "object",
                              properties: {
                                _id: { type: "string" },
                                title: { type: "string" },
                                description: { type: "string" },
                                thumbnailUrl: { type: "string", nullable: true },
                                planName: { type: "string" },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/courses/has-access": {
      get: {
        tags: ["Courses & LMS"],
        summary: "Check if the logged-in user has any active course access",
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: "Has access status",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    hasCourses: { type: "boolean", example: true },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/courses/{courseId}/videos": {
      get: {
        tags: ["Courses & LMS"],
        summary: "Get READY + published video lessons for an entitled course",
        description: "Note: Video objects do **not** include `thumbnailUrl`.",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/CourseIdParam" }],
        responses: {
          200: {
            description: "Videos list with watch progress metadata",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    course: { type: "object" },
                    videos: { type: "array", items: { type: "object" } },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/videos/{videoId}/playback-token": {
      post: {
        tags: ["Video Streaming & DRM"],
        summary: "Request video playback token / session",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/VideoIdParam" }],
        responses: {
          200: {
            description: "Playback token generated with stream URLs",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    url: {
                      type: "string",
                      example: "/api/videos/671e.../hls/manifest.m3u8?token=9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
                    },
                    hlsUrl: { type: "string" },
                    sessionToken: { type: "string" },
                    token: { type: "string" },
                    expiresAt: { type: "string", format: "date-time" },
                    totalWatchedSeconds: { type: "number", example: 0 },
                    maxAllowedSeconds: { type: "number", example: 1200 },
                    videoDurationSeconds: { type: "number", example: 600 },
                    multiplier: { type: "number", example: 2 },
                    remainingSeconds: { type: "number", example: 1200 },
                    lastPositionSeconds: { type: "number", example: 0 },
                    currentVideoRemainingSeconds: { type: "number", example: 600 },
                    completedWatches: { type: "number", example: 0 },
                    clientIp: { type: "string" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/videos/{videoId}/watch-event": {
      post: {
        tags: ["Video Streaming & DRM"],
        summary: "Report video watch heartbeat / security event",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/VideoIdParam" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["token", "type"],
                properties: {
                  token: { type: "string", description: "Playback session token" },
                  type: {
                    type: "string",
                    enum: [
                      "started",
                      "heartbeat",
                      "ended",
                      "recording_suspected",
                      "screenshot_suspected",
                      "incognito_suspected",
                      "blur_suspected",
                    ],
                    example: "heartbeat",
                  },
                  seconds: { type: "number", example: 30 },
                  positionSeconds: { type: "number", example: 1200 },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Watch event saved" } },
      },
    },
    "/videos/{videoId}/hls/manifest.m3u8": {
      get: {
        tags: ["Video Streaming & DRM"],
        summary: "Stream HLS playlist for encrypted video playback",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/VideoIdParam" }],
        responses: {
          200: {
            description: "HLS m3u8 playlist stream",
            content: { "application/vnd.apple.mpegurl": {} },
          },
        },
      },
    },
    "/videos/{videoId}/hls/{segment}": {
      get: {
        tags: ["Video Streaming & DRM"],
        summary: "Stream HLS segment (.ts) or variant playlist using signed stream token",
        parameters: [
          { $ref: "#/components/parameters/VideoIdParam" },
          { in: "path", name: "segment", required: true, schema: { type: "string" }, example: "720p/seg_000.ts" },
          { in: "query", name: "token", required: true, schema: { type: "string" }, description: "Stream token from manifest/playback-token" },
        ],
        responses: {
          200: { description: "HLS segment stream" },
          401: { description: "Invalid or expired stream token" },
        },
      },
    },
    "/videos/{videoId}/key": {
      get: {
        tags: ["Video Streaming & DRM"],
        summary: "Fetch AES-128 HLS Decryption Key for playback",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/VideoIdParam" }],
        responses: {
          200: {
            description: "Raw 16-byte AES-128 key",
            content: { "application/octet-stream": {} },
          },
        },
      },
    },

    /* ─── Payments & Refunds (Student) ─── */
    "/payments/order": {
      post: {
        tags: ["Payments & Refunds"],
        summary: "Create Razorpay order for purchasing a plan",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/OrderRequest" } },
          },
        },
        responses: {
          200: { description: "Razorpay order object with orderId and amount" },
        },
      },
    },
    "/payments/verify": {
      post: {
        tags: ["Payments & Refunds"],
        summary: "Verify Razorpay payment signature after successful checkout",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["razorpay_order_id", "razorpay_payment_id", "razorpay_signature"],
                properties: {
                  razorpay_order_id: { type: "string" },
                  razorpay_payment_id: { type: "string" },
                  razorpay_signature: { type: "string" },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Payment verified successfully & plan unlocked" } },
      },
    },
    "/payments/failed": {
      post: {
        tags: ["Payments & Refunds"],
        summary: "Mark payment order as failed on modal dismiss/failure",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["razorpay_order_id"],
                properties: {
                  razorpay_order_id: { type: "string" },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Payment order marked as failed" } },
      },
    },
    "/payments/mine": {
      get: {
        tags: ["Payments & Refunds"],
        summary: "List user purchase / transaction history",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "Array of user payment receipts" } },
      },
    },
    "/payments/refund": {
      post: {
        tags: ["Payments & Refunds"],
        summary: "Request refund for a purchased plan (Student)",
        description: "Creates a refund ticket within the 3-day guarantee window (Rate-limited: 5 req / 15 min).",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/RefundRequest" } },
          },
        },
        responses: {
          201: { description: "Refund ticket created successfully" },
          400: { description: "Invalid request, not eligible, or past 3-day window" },
          401: { description: "Unauthorized" },
        },
      },
    },

    /* ─── Leads ─── */
    "/leads": {
      post: {
        tags: ["Leads & Contacts"],
        summary: "Submit a Demo or Callback enquiry request",
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/LeadRequest" } },
          },
        },
        responses: { 201: { description: "Lead enquiry received" } },
      },
      get: {
        tags: ["Leads & Contacts"],
        summary: "List all leads (Admin only alias)",
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: "List of leads" },
          403: { description: "Forbidden" },
        },
      },
    },

    /* ─── Admin Dashboard, Users, Payments, Leads, CMS, Settings, Security ─── */
    "/admin/dashboard": {
      get: {
        tags: ["Admin Core"],
        summary: "Get dashboard stats & IST trend buckets (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "from", schema: { type: "string", example: "2026-11-01" }, description: "Start date (YYYY-MM-DD, IST)" },
          { in: "query", name: "to", schema: { type: "string", example: "2026-12-26" }, description: "End date (YYYY-MM-DD, IST). Daily buckets when span <= 45 days, monthly otherwise (max 731 days)." },
        ],
        responses: { 200: { description: "Dashboard KPIs and trend series" } },
      },
    },
    "/admin/users": {
      get: {
        tags: ["Admin Core"],
        summary: "List users (Admin only)",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "List of users" } },
      },
    },
    "/admin/payments": {
      get: {
        tags: ["Admin Core"],
        summary: "List payments (Admin only)",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "List of payments" } },
      },
    },
    "/admin/leads": {
      get: {
        tags: ["Admin Core"],
        summary: "List demo/callback leads (Admin only)",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "List of leads" } },
      },
    },
    "/admin/leads/{id}": {
      patch: {
        tags: ["Admin Core"],
        summary: "Update lead status (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["status"],
                properties: {
                  status: { type: "string", enum: ["new", "contacted", "closed"] },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Updated lead" } },
      },
      delete: {
        tags: ["Admin Core"],
        summary: "Delete lead (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        responses: { 200: { description: "Lead deleted" } },
      },
    },
    "/admin/resources/{resource}": {
      get: {
        tags: ["Admin CMS"],
        summary: "List CMS resource items (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ in: "path", name: "resource", required: true, schema: { type: "string" }, example: "plans" }],
        responses: { 200: { description: "Resource items" } },
      },
      post: {
        tags: ["Admin CMS"],
        summary: "Create CMS resource item (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ in: "path", name: "resource", required: true, schema: { type: "string" } }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
        responses: { 201: { description: "Created resource item" } },
      },
    },
    "/admin/resources/{resource}/{id}": {
      patch: {
        tags: ["Admin CMS"],
        summary: "Update CMS resource item (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "path", name: "resource", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/ObjectIdParam" },
        ],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
        responses: { 200: { description: "Updated resource item" } },
      },
      delete: {
        tags: ["Admin CMS"],
        summary: "Delete CMS resource item (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "path", name: "resource", required: true, schema: { type: "string" } },
          { $ref: "#/components/parameters/ObjectIdParam" },
        ],
        responses: { 200: { description: "Deleted" } },
      },
    },
    "/admin/settings/{key}": {
      get: {
        tags: ["Admin CMS"],
        summary: "Get site setting by key (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ in: "path", name: "key", required: true, schema: { type: "string" } }],
        responses: { 200: { description: "Setting value" } },
      },
      put: {
        tags: ["Admin CMS"],
        summary: "Upsert site setting by key (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ in: "path", name: "key", required: true, schema: { type: "string" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["value"],
                properties: { value: {} },
              },
            },
          },
        },
        responses: { 200: { description: "Setting saved" } },
      },
    },
    "/admin/security-incidents": {
      get: {
        tags: ["Admin Security"],
        summary: "List DRM / screen recording incidents (Admin only)",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "List of incidents" } },
      },
    },
    "/admin/security-incidents/{id}/resolve": {
      post: {
        tags: ["Admin Security"],
        summary: "Mark incident resolved (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        requestBody: {
          content: { "application/json": { schema: { $ref: "#/components/schemas/AdminIncidentActionRequest" } } },
        },
        responses: { 200: { description: "Incident resolved" } },
      },
    },
    "/admin/security-incidents/{id}/revoke-plan": {
      post: {
        tags: ["Admin Security"],
        summary: "Revoke user plan access from incident (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        requestBody: {
          content: { "application/json": { schema: { $ref: "#/components/schemas/AdminIncidentActionRequest" } } },
        },
        responses: { 200: { description: "Plan access revoked" } },
      },
    },
    "/admin/security-incidents/{id}/ban-user": {
      post: {
        tags: ["Admin Security"],
        summary: "Ban user account from incident (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        requestBody: {
          content: { "application/json": { schema: { $ref: "#/components/schemas/AdminIncidentActionRequest" } } },
        },
        responses: { 200: { description: "User banned" } },
      },
    },

    /* ─── Admin Refunds ─── */
    "/admin/refunds": {
      get: {
        tags: ["Admin Refunds"],
        summary: "List all student refund tickets (Admin only)",
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: "List of refund tickets with user, plan, and payment details" },
          401: { description: "Unauthorized" },
          403: { description: "Forbidden - Admin access required" },
        },
      },
    },
    "/admin/refunds/{id}/context": {
      get: {
        tags: ["Admin Refunds"],
        summary: "Fetch student course/watch context for a refund ticket (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        responses: {
          200: { description: "Refund decision context (courses, watch stats, payment info)" },
          404: { description: "Ticket not found" },
        },
      },
    },
    "/admin/refunds/{id}/approve": {
      post: {
        tags: ["Admin Refunds"],
        summary: "Approve a refund ticket & trigger Razorpay gateway refund (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        requestBody: {
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/AdminRefundResolveRequest" } },
          },
        },
        responses: {
          200: { description: "Refund approved and processed via Razorpay" },
          400: { description: "Ticket is not in pending_review status" },
          404: { description: "Ticket not found" },
        },
      },
    },
    "/admin/refunds/{id}/reject": {
      post: {
        tags: ["Admin Refunds"],
        summary: "Reject a refund ticket request (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        requestBody: {
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/AdminRefundResolveRequest" } },
          },
        },
        responses: {
          200: { description: "Refund ticket marked as rejected" },
          400: { description: "Ticket is not in pending_review status" },
          404: { description: "Ticket not found" },
        },
      },
    },

    /* ─── Admin Books ─── */
    "/admin/books": {
      get: {
        tags: ["Admin Books"],
        summary: "List all uploaded books (Admin only)",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "List of books" } },
      },
    },
    "/admin/books/upload": {
      post: {
        tags: ["Admin Books"],
        summary: "Upload book PDF (multipart/form-data, max 50 MB) (Admin only)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                properties: {
                  file: { type: "string", format: "binary", description: "PDF file" },
                  title: { type: "string" },
                  description: { type: "string" },
                },
              },
            },
          },
        },
        responses: { 201: { description: "Book uploaded" } },
      },
    },
    "/admin/books/{id}": {
      patch: {
        tags: ["Admin Books"],
        summary: "Update book metadata (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        requestBody: {
          content: { "application/json": { schema: { $ref: "#/components/schemas/BookUpdateRequest" } } },
        },
        responses: { 200: { description: "Updated book" } },
      },
      delete: {
        tags: ["Admin Books"],
        summary: "Delete book and its stored file (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        responses: { 200: { description: "Book deleted" } },
      },
    },

    /* ─── Admin LMS (Categories, Courses, Thumbnails, Videos) ─── */
    "/admin/lms/categories": {
      get: {
        tags: ["Admin LMS"],
        summary: "List course categories (Admin only)",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "List of categories" } },
      },
      post: {
        tags: ["Admin LMS"],
        summary: "Create course category (Admin only)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/CategoryCreateRequest" } } },
        },
        responses: { 201: { description: "Category created" }, 409: { description: "Duplicate slug" } },
      },
    },
    "/admin/lms/categories/{id}": {
      patch: {
        tags: ["Admin LMS"],
        summary: "Update course category (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/CategoryUpdateRequest" } } },
        },
        responses: { 200: { description: "Category updated" } },
      },
      delete: {
        tags: ["Admin LMS"],
        summary: "Delete category, its courses, videos, and thumbnails (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        responses: { 200: { description: "Category deleted" } },
      },
    },
    "/admin/lms/courses": {
      get: {
        tags: ["Admin LMS"],
        summary: "List all courses with serialized thumbnailUrl (Admin only)",
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: "List of courses",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean", example: true },
                    courses: { type: "array", items: { $ref: "#/components/schemas/CourseResponse" } },
                  },
                },
              },
            },
          },
        },
      },
      post: {
        tags: ["Admin LMS"],
        summary: "Create a course (Admin only)",
        description: "Unique constraint on `(category, plan, title)` (case-insensitive).",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/CourseCreateRequest" } } },
        },
        responses: {
          201: { description: "Course created" },
          409: { description: "DUPLICATE_COURSE" },
        },
      },
    },
    "/admin/lms/courses/{id}": {
      patch: {
        tags: ["Admin LMS"],
        summary: "Update course details or publish status (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/CourseUpdateRequest" } } },
        },
        responses: {
          200: { description: "Updated course with thumbnailUrl" },
          404: { description: "Course not found" },
          409: { description: "DUPLICATE_COURSE" },
        },
      },
      delete: {
        tags: ["Admin LMS"],
        summary: "Delete course, its video artifacts, and public thumbnail (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        responses: { 200: { description: "Course deleted" } },
      },
    },
    "/admin/lms/courses/{id}/thumbnail": {
      post: {
        tags: ["Admin LMS"],
        summary: "Upload or replace course thumbnail (Admin only)",
        description:
          "Handles both **first upload and replacement** atomically (no separate PATCH/PUT). Accepts JPEG, PNG, or WebP (`multipart/form-data`, field name `thumbnail` or `file`, max **2 MB**, magic-byte verified, SVG rejected). Stores in public read-only `ma-public-assets` bucket with UUID key and deletes the old object fire-and-forget.",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["thumbnail"],
                properties: {
                  thumbnail: {
                    type: "string",
                    format: "binary",
                    description: "JPEG, PNG, or WebP image (<= 2 MB)",
                  },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: "Thumbnail uploaded/replaced",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ThumbnailUpdateResponse" } },
            },
          },
          400: { description: "THUMBNAIL_REQUIRED or invalid multipart" },
          404: { description: "Course not found" },
          413: { description: "THUMBNAIL_TOO_LARGE (> 2 MB)" },
          415: { description: "INVALID_THUMBNAIL_TYPE / INVALID_THUMBNAIL_CONTENT" },
        },
      },
      delete: {
        tags: ["Admin LMS"],
        summary: "Remove course thumbnail from DB and public bucket (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        responses: {
          200: {
            description: "Thumbnail removed",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ThumbnailUpdateResponse" } },
            },
          },
          404: { description: "Course not found" },
        },
      },
    },
    "/admin/lms/videos": {
      get: {
        tags: ["Admin LMS"],
        summary: "List video lessons (optionally filtered by courseId) (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ in: "query", name: "courseId", schema: { type: "string", pattern: "^[0-9a-fA-F]{24}$" } }],
        responses: { 200: { description: "List of videos" } },
      },
      post: {
        tags: ["Admin LMS"],
        summary: "Create video metadata before upload (Admin only)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/VideoMetaCreateRequest" } } },
        },
        responses: { 201: { description: "Video metadata created (status: PENDING)" } },
      },
    },
    "/admin/lms/videos/{id}": {
      patch: {
        tags: ["Admin LMS"],
        summary: "Update video metadata or publish status (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/VideoMetaUpdateRequest" } } },
        },
        responses: {
          200: { description: "Video updated" },
          400: { description: "VIDEO_NOT_READY if publishing before transcoding completes" },
        },
      },
      delete: {
        tags: ["Admin LMS"],
        summary: "Delete video and purge HLS artifacts (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        responses: { 200: { description: "Video deleted" } },
      },
    },
    "/admin/lms/courses/{courseId}/videos/reorder": {
      patch: {
        tags: ["Admin LMS"],
        summary: "Reorder all videos inside a course atomically (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/CourseIdParam" }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/ReorderVideosRequest" } } },
        },
        responses: {
          200: { description: "Reordered videos list" },
          400: { description: "INVALID_VIDEO_ORDER" },
        },
      },
    },
    "/admin/lms/videos/upload": {
      post: {
        tags: ["Admin LMS"],
        summary: "Upload new MP4 lesson (multipart/form-data, max 5 GB) (Admin only)",
        description: "Queues FFmpeg HLS transcoding job into BullMQ.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                properties: {
                  video: { type: "string", format: "binary", description: "MP4 video file" },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Video uploaded and queued for transcoding" } },
      },
    },
    "/admin/lms/videos/{id}/upload": {
      post: {
        tags: ["Admin LMS"],
        summary: "Upload or replace MP4 file for an existing video ID (Admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/ObjectIdParam" }],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                properties: {
                  video: { type: "string", format: "binary", description: "MP4 video file" },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Video replaced and re-queued for transcoding" } },
      },
    },

    /* ─── Webhooks (Internal / Gateway Only) ─── */
    "/payments/webhook": {
      post: {
        tags: ["Webhooks (Gateway Only)"],
        summary: "Razorpay webhook receiver (raw body signature verified)",
        description: "Called by Razorpay servers only — do not invoke from Web or Flutter clients.",
        responses: { 200: { description: "Webhook acknowledged" } },
      },
    },
    "/webhooks/brevo": {
      post: {
        tags: ["Webhooks (Gateway Only)"],
        summary: "Brevo email delivery/bounce webhook receiver",
        description: "Called by Brevo servers only — do not invoke from Web or Flutter clients.",
        responses: { 200: { description: "Webhook acknowledged" } },
      },
    },
  },
};
