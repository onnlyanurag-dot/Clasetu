import * as Sentry from "@sentry/react";

const PHONE_LIKE_PATTERN = /(?:\+?\d[\d\s\-()]{8,}\d)/g;
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

let sentryInitialized = false;

function scrubText(value: string): string {
  return value
    .replace(EMAIL_PATTERN, "[redacted-email]")
    .replace(PHONE_LIKE_PATTERN, "[redacted-phone]");
}

function sanitizeCollectionPath(path?: string | null): string | undefined {
  if (!path || typeof path !== "string") return undefined;
  // Keep only the top-level collection segment (e.g. "students", "fees") to avoid leaking doc/student IDs
  const segment = path.split("/").filter(Boolean)[0];
  return segment ? segment.slice(0, 40) : undefined;
}

export function initSentry(): void {
  if (sentryInitialized) return;

  const dsn = import.meta.env.VITE_SENTRY_DSN?.trim();
  if (!dsn || !import.meta.env.PROD) {
    return;
  }

  Sentry.init({
    dsn,
    enabled: import.meta.env.PROD,
    environment: import.meta.env.MODE,
    tracesSampleRate: 0.1,
    ignoreErrors: [
      // Ignore benign WebSocket/HMR noise and aborted user requests
      /WebSocket/i,
      /AbortError/i,
      "ResizeObserver loop limit exceeded",
    ],
    beforeSend(event) {
      // Never transmit user emails, IPs, names, or request payloads
      if (event.user) {
        delete event.user.email;
        delete event.user.ip_address;
        delete event.user.username;
      }

      if (event.request) {
        delete event.request.data;
        delete event.request.cookies;
        delete event.request.query_string;
        if (event.request.headers) {
          delete event.request.headers.Authorization;
          delete event.request.headers.authorization;
          delete event.request.headers.Cookie;
          delete event.request.headers.cookie;
        }
        if (event.request.url) {
          event.request.url = event.request.url.split("?")[0];
        }
      }

      if (event.message) {
        event.message = scrubText(event.message);
      }

      if (event.exception?.values) {
        event.exception.values = event.exception.values.map((ex) => ({
          ...ex,
          value: ex.value ? scrubText(ex.value) : ex.value,
        }));
      }

      return event;
    },
    beforeBreadcrumb(breadcrumb) {
      if (breadcrumb.message) {
        breadcrumb.message = scrubText(breadcrumb.message);
      }
      if (breadcrumb.data) {
        const sanitized: Record<string, unknown> = {};
        if (typeof breadcrumb.data.url === "string") {
          sanitized.url = breadcrumb.data.url.split("?")[0];
        }
        if (typeof breadcrumb.data.method === "string") {
          sanitized.method = breadcrumb.data.method;
        }
        if (typeof breadcrumb.data.status_code === "number") {
          sanitized.status_code = breadcrumb.data.status_code;
        }
        breadcrumb.data = sanitized;
      }
      return breadcrumb;
    },
  });

  sentryInitialized = true;
}

export interface SafeErrorContext {
  area?: "firestore" | "api" | "ui" | "import" | "unknown";
  operation?: string;
  path?: string | null;
  statusCode?: number;
}

/**
 * Safely reports caught Firestore, API, or runtime errors to Sentry when enabled.
 * Strips PII (phone numbers, emails, document IDs, and payloads) before dispatch.
 */
export function reportError(error: unknown, context: SafeErrorContext = {}): void {
  if (!sentryInitialized) return;

  const normalizedError =
    error instanceof Error
      ? new Error(scrubText(error.message))
      : new Error(scrubText(String(error ?? "Unknown error")));

  if (error instanceof Error && error.name) {
    normalizedError.name = error.name;
  }

  Sentry.withScope((scope) => {
    scope.setTag("area", context.area || "unknown");
    if (context.operation) {
      scope.setTag("operation", context.operation.slice(0, 40));
    }
    const collectionName = sanitizeCollectionPath(context.path);
    if (collectionName) {
      scope.setTag("collection", collectionName);
    }
    if (typeof context.statusCode === "number") {
      scope.setTag("status_code", String(context.statusCode));
    }
    Sentry.captureException(normalizedError);
  });
}
