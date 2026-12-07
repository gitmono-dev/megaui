"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { getTranslation, type SupportedLocale } from "@megaui/i18n";
import { MEGA_RADIUS_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

import { authClient } from "@/lib/auth-client";

export function VerifyEmailClient({
  locale,
  token,
}: {
  readonly locale: SupportedLocale;
  readonly token: string;
}) {
  const t = getTranslation(locale);
  const labels = t.workspace.admin.users;
  const { data: session, isPending } = authClient.useSession();
  const [status, setStatus] = useState<"idle" | "working" | "success" | "error">("idle");
  const attemptedRef = useRef(false);

  const callbackUrl = token
    ? `/${locale}/system-admin/verify-email?token=${encodeURIComponent(token)}`
    : `/${locale}/system-admin/verify-email`;

  useEffect(() => {
    if (!token || isPending || !session?.user || attemptedRef.current) return;
    attemptedRef.current = true;
    setStatus("working");
    void fetch("/api/mega/system-admin/verify-email/consume", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then((res) => {
        setStatus(res.ok ? "success" : "error");
      })
      .catch(() => {
        setStatus("error");
      });
  }, [isPending, session?.user, token]);

  return (
    <main
      data-mega-admin="verify-email"
      style={{
        alignItems: "center",
        background: MEGA_TOKENS.bg,
        color: MEGA_TOKENS.text,
        display: "flex",
        justifyContent: "center",
        minHeight: "100vh",
        padding: 24,
      }}
    >
      <section
        style={{
          background: "var(--mega-surface)",
          border: `1px solid ${MEGA_TOKENS.border}`,
          borderRadius: MEGA_RADIUS_TOKENS.md,
          display: "grid",
          gap: 14,
          maxWidth: 460,
          padding: 24,
          width: "100%",
        }}
      >
        <h1 style={{ fontSize: 20, fontWeight: 650, margin: 0 }}>{labels.verifyTitle}</h1>

        {!token ? (
          <p role="alert" style={{ color: MEGA_TOKENS.danger, fontSize: 13, margin: 0 }}>
            {labels.verifyMissingToken}
          </p>
        ) : isPending ? (
          <p style={{ color: MEGA_TOKENS.muted, fontSize: 13, margin: 0 }}>{labels.verifyWorking}</p>
        ) : !session?.user ? (
          <>
            <p style={{ color: MEGA_TOKENS.muted, fontSize: 13, margin: 0 }}>
              {labels.verifySignInPrompt}
            </p>
            <div>
              <Link
                href={`/${locale}/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`}
                style={{
                  background: MEGA_TOKENS.accent,
                  borderRadius: 6,
                  color: "#ffffff",
                  display: "inline-block",
                  fontSize: 13,
                  fontWeight: 600,
                  padding: "8px 14px",
                  textDecoration: "none",
                }}
              >
                {labels.verifySignInAction}
              </Link>
            </div>
          </>
        ) : status === "success" ? (
          <>
            <p data-mega-admin="verify-success" style={{ color: MEGA_TOKENS.success, fontSize: 13, margin: 0 }}>
              {labels.verifySuccess}
            </p>
            <div>
              <Link
                href={`/${locale}/workspace/admin`}
                style={{
                  background: MEGA_TOKENS.accent,
                  borderRadius: 6,
                  color: "#ffffff",
                  display: "inline-block",
                  fontSize: 13,
                  fontWeight: 600,
                  padding: "8px 14px",
                  textDecoration: "none",
                }}
              >
                {labels.goToAdmin}
              </Link>
            </div>
          </>
        ) : status === "error" ? (
          <p role="alert" style={{ color: MEGA_TOKENS.danger, fontSize: 13, margin: 0 }}>
            {labels.verifyInvalid}
          </p>
        ) : (
          <p style={{ color: MEGA_TOKENS.muted, fontSize: 13, margin: 0 }}>{labels.verifyWorking}</p>
        )}
      </section>
    </main>
  );
}
