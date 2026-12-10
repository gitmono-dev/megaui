// megaui:apps/next-app/lib/mega-api.ts@0ff3a9d (megaErrorResponse)
//
// Diff vs upstream (GC-03 / DEBT-03 / WA-03):
// - Single exit for Mega/mega2/zod → HTTP status + JSON envelope + i18n
//   messageKey (GC-04). upstream mapped errors inline in mega-api.ts.
// - Unknown/internal errors never leak cause messages (GC-07 / ER-11).

import {
  MEGA_ERROR_CODES,
  MegaBadRequestError,
  MegaConflictError,
  MegaError,
  MegaForbiddenError,
  MegaInternalError,
  MegaNotFoundError,
  MegaStableConflictError,
  MegaUpstreamUnknownError,
  MegaTitleConflictError,
  MegaUnauthorizedError,
  SearchCjkScaleExceededError,
  serializeMegaError,
} from "@megaui/engine";
import { getTranslation, resolveApiLocale, type SupportedLocale } from "@megaui/i18n";
import { z } from "zod";

import type { MegaHttpFailureBody } from "./envelope";
import { OrionAuthzError } from "./orion-authz";

export class MegaApiInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MegaApiInputError";
  }
}

const MEGA_ERROR_MESSAGE_KEYS: Record<string, string> = {
  [MEGA_ERROR_CODES.UNAUTHORIZED]: "errors.auth.unauthorized",
  [MEGA_ERROR_CODES.BAD_REQUEST]: "errors.mega.badRequest",
  [MEGA_ERROR_CODES.NOT_FOUND]: "errors.mega.notFound",
  [MEGA_ERROR_CODES.FORBIDDEN]: "errors.mega.forbidden",
  [MEGA_ERROR_CODES.CONFLICT]: "errors.mega.conflict",
  [MEGA_ERROR_CODES.TITLE_CONFLICT]: "errors.mega.titleConflict",
  [MEGA_ERROR_CODES.INTERNAL]: "errors.mega.internal",
  [MEGA_ERROR_CODES.SEARCH_CJK_SCALE_EXCEEDED]: "errors.search.cjkScaleExceeded",
  [MEGA_ERROR_CODES.LAST_SYSTEM_ADMIN]: "errors.mega.lastSystemAdmin",
  [MEGA_ERROR_CODES.OPERATION_MISMATCH]: "errors.mega.operationMismatch",
  [MEGA_ERROR_CODES.IN_PROGRESS]: "errors.mega.inProgress",
  [MEGA_ERROR_CODES.UNKNOWN_OUTCOME]: "errors.mega.unknownOutcome",
  [MEGA_ERROR_CODES.UPSTREAM_NO_CHANGE]: "errors.mega.upstreamNoChange",
  [MEGA_ERROR_CODES.UPSTREAM_UNKNOWN]: "errors.mega.upstreamUnknown",
  [MEGA_ERROR_CODES.MEGA2_CODE_ADMIN_REQUIRED]: "errors.mega.mega2CodeAdminRequired",
  [MEGA_ERROR_CODES.CODE_ADMIN_API_UNAVAILABLE]: "errors.mega.codeAdminApiUnavailable",
  [MEGA_ERROR_CODES.MEGA2_CODE_ADMIN_UNAVAILABLE]: "errors.mega.mega2CodeAdminUnavailable",
};

function resolveMessageKey(code: string): string {
  return MEGA_ERROR_MESSAGE_KEYS[code] ?? "errors.mega.internal";
}

function readNestedMessage(
  t: ReturnType<typeof getTranslation>,
  messageKey: string,
): string {
  const segments = messageKey.split(".");
  let current: unknown = t;
  for (const segment of segments) {
    if (typeof current !== "object" || current === null || !(segment in current)) {
      return getTranslation("en").errors.mega.internal;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return typeof current === "string" ? current : getTranslation("en").errors.mega.internal;
}

function localizeFailure(
  code: string,
  fallbackMessage: string,
  locale: SupportedLocale,
): MegaHttpFailureBody["error"] {
  const messageKey = resolveMessageKey(code);
  const localized = readNestedMessage(getTranslation(locale), messageKey);
  return {
    code,
    messageKey,
    message: localized || fallbackMessage,
  };
}

export function mapMegaErrorToHttpResponse(
  error: unknown,
  request?: Request,
): { status: number; body: MegaHttpFailureBody } {
  const locale = request ? resolveApiLocale(request) : ("en" as SupportedLocale);

  if (error instanceof OrionAuthzError) {
    const statusMessageKey =
      error.status === 400
        ? "errors.mega.badRequest"
        : error.status === 401
          ? "errors.auth.unauthorized"
          : error.status === 403
            ? "errors.mega.forbidden"
            : error.status === 404
              ? "errors.mega.notFound"
              : "errors.mega.internal";
    return {
      status: error.status,
      body: {
        error: {
          code: error.code,
          messageKey: statusMessageKey,
          message: readNestedMessage(getTranslation(locale), statusMessageKey),
        },
      },
    };
  }

  const serialized = serializeMegaError(error);
  const code = serialized.error.code;

  // Mega2 refused a Cedar ACL change (409 conflict / 400 validation): keep its detail,
  // e.g. which repository still references a group, after the localized summary.
  if (error instanceof Error && (error.name === "Mega2CedarConflictError" || error.name === "Mega2CedarRejectedError")) {
    const conflict = error.name === "Mega2CedarConflictError";
    const messageKey = conflict ? "errors.mega.cedarConflict" : "errors.mega.cedarRejected";
    const summary = readNestedMessage(getTranslation(locale), messageKey);
    return {
      status: conflict ? 409 : 400,
      body: {
        error: {
          code: conflict ? "MEGA2_CEDAR_CONFLICT" : "MEGA2_CEDAR_REJECTED",
          messageKey,
          message: error.message ? `${summary}: ${error.message}` : summary,
        },
      },
    };
  }
  if (error instanceof Error && error.name === "Mega2UnavailableError") {
    return { status: 503, body: { error: { code: "MEGA2_UNAVAILABLE", messageKey: "errors.mega.mega2Unavailable", message: readNestedMessage(getTranslation(locale), "errors.mega.mega2Unavailable") } } };
  }
  if (error instanceof MegaApiInputError || error instanceof z.ZodError) {
    const message =
      error instanceof MegaApiInputError
        ? error.message
        : "Invalid Mega API input";
    return {
      status: 400,
      body: {
        error: localizeFailure(MEGA_ERROR_CODES.BAD_REQUEST, message, locale),
      },
    };
  }

  if (error instanceof MegaUnauthorizedError) {
    return {
      status: 401,
      body: {
        error: localizeFailure(code, serialized.error.message, locale),
      },
    };
  }

  if (error instanceof MegaForbiddenError) {
    return {
      status: 403,
      body: {
        error: localizeFailure(code, serialized.error.message, locale),
      },
    };
  }

  if (error instanceof MegaNotFoundError) {
    return {
      status: 404,
      body: {
        error: localizeFailure(code, serialized.error.message, locale),
      },
    };
  }

  if (
    error instanceof MegaTitleConflictError ||
    error instanceof MegaConflictError ||
    error instanceof MegaStableConflictError
  ) {
    return {
      status: 409,
      body: {
        error: localizeFailure(code, serialized.error.message, locale),
      },
    };
  }

  if (error instanceof MegaBadRequestError) {
    return {
      status: 400,
      body: {
        error: localizeFailure(code, serialized.error.message, locale),
      },
    };
  }

  if (error instanceof SearchCjkScaleExceededError) {
    const body = {
      error: {
        code: MEGA_ERROR_CODES.SEARCH_CJK_SCALE_EXCEEDED,
        messageKey: "errors.search.cjkScaleExceeded",
      },
    } as MegaHttpFailureBody;
    return { status: 503, body };
  }

  if (error instanceof Error && error.name === "Mega2CodeAdminRequiredError") {
    return { status: 403, body: { error: { code: "MEGA2_CODE_ADMIN_REQUIRED", messageKey: "errors.mega.mega2CodeAdminRequired", message: readNestedMessage(getTranslation(locale), "errors.mega.mega2CodeAdminRequired") } } };
  }
  if (error instanceof Error && error.name === "Mega2CodeAdminUnavailableError") {
    return { status: 403, body: { error: { code: "MEGA2_CODE_ADMIN_UNAVAILABLE", messageKey: "errors.mega.mega2CodeAdminUnavailable", message: readNestedMessage(getTranslation(locale), "errors.mega.mega2CodeAdminUnavailable") } } };
  }
  if (error instanceof Error && error.name === "CodeAdminApiUnavailableError") {
    return { status: 503, body: { error: { code: "CODE_ADMIN_API_UNAVAILABLE", messageKey: "errors.mega.codeAdminApiUnavailable", message: readNestedMessage(getTranslation(locale), "errors.mega.codeAdminApiUnavailable") } } };
  }

  if (error instanceof MegaUpstreamUnknownError) {
    return {
      status: 504,
      body: {
        error: localizeFailure(error.code, error.message, locale),
      },
    };
  }

  if (error instanceof Error && (error.name === "SystemAdminCredentialError" || error.name === "SystemAdminGateUnavailableError")) {
    return {
      status: 503,
      body: {
        error: localizeFailure(MEGA_ERROR_CODES.INTERNAL, "SYSTEM_ADMIN_CREDENTIAL_FAILED", locale),
      },
    };
  }

  if (error instanceof MegaInternalError || !(error instanceof MegaError)) {
    return {
      status: 500,
      body: {
        error: localizeFailure(
          MEGA_ERROR_CODES.INTERNAL,
          serialized.error.message,
          locale,
        ),
      },
    };
  }

  return {
    status: 500,
    body: {
      error: localizeFailure(code, serialized.error.message, locale),
    },
  };
}

export function unauthorizedMegaResponse(request: Request): {
  status: number;
  body: MegaHttpFailureBody;
} {
  return mapMegaErrorToHttpResponse(new MegaUnauthorizedError("Unauthorized"), request);
}
