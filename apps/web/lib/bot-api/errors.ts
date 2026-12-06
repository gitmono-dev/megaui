// BOT-21: Structured HTTP error envelope for /api/mega/bot/v1/** endpoints.
import { NextResponse } from "next/server";
import {
  BotDmForbiddenError,
  BotPathDeniedError,
  BotScopeDeniedError,
  MegaBadRequestError,
  MegaConflictError,
  MegaForbiddenError,
  MegaNotFoundError,
  MegaStableConflictError,
  MegaUnauthorizedError,
} from "@megaui/engine";

export type BotApiErrorCode =
  | "BOT_TOKEN_INVALID"
  | "BOT_GRANT_INVALID"
  | "BOT_DELEGATOR_UNAVAILABLE"
  | "BOT_SCOPE_DENIED"
  | "BOT_PATH_DENIED"
  | "BOT_ROUTE_FORBIDDEN"
  | "BOT_CL_STATUS_FORBIDDEN"
  | "BOT_DM_FORBIDDEN"
  | "BOT_UPSTREAM_UNCONFIGURED"
  | "BOT_UPSTREAM_ERROR"
  | "BOT_DOC_LOCKED"
  | "BOT_METHOD_NOT_ALLOWED"
  | "MEGA_BAD_REQUEST"
  | "MEGA_CONFLICT"
  | "MEGA_FORBIDDEN"
  | "MEGA_NOT_FOUND"
  | "MEGA_INTERNAL_ERROR";

export class BotApiError extends Error {
  readonly status: number;
  readonly code: BotApiErrorCode;

  constructor(status: number, code: BotApiErrorCode, message: string) {
    super(message);
    this.name = "BotApiError";
    this.status = status;
    this.code = code;
  }
}

export function botApiSuccessResponse<T>(
  data: T,
  init?: ResponseInit,
): NextResponse<{ data: T }> {
  return NextResponse.json({ data }, init);
}

export function botApiErrorResponse(error: unknown): NextResponse<{
  error: { code: string; message: string };
}> {
  if (error instanceof BotApiError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: error.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (error instanceof BotScopeDeniedError) {
    return NextResponse.json(
      { error: { code: "BOT_SCOPE_DENIED", message: error.message } },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (error instanceof BotPathDeniedError) {
    return NextResponse.json(
      { error: { code: "BOT_PATH_DENIED", message: error.message } },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (error instanceof BotDmForbiddenError) {
    return NextResponse.json(
      { error: { code: "BOT_DM_FORBIDDEN", message: error.message } },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (error instanceof MegaUnauthorizedError) {
    return NextResponse.json(
      { error: { code: "BOT_TOKEN_INVALID", message: error.message } },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (error instanceof MegaForbiddenError) {
    return NextResponse.json(
      { error: { code: "MEGA_FORBIDDEN", message: error.message } },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (error instanceof MegaNotFoundError) {
    return NextResponse.json(
      { error: { code: "MEGA_NOT_FOUND", message: error.message } },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (error instanceof MegaConflictError || error instanceof MegaStableConflictError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: 409, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (error instanceof MegaBadRequestError) {
    return NextResponse.json(
      { error: { code: "MEGA_BAD_REQUEST", message: error.message } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.json(
    {
      error: {
        code: "MEGA_INTERNAL_ERROR",
        message: "Unable to process Bot API request",
      },
    },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}
