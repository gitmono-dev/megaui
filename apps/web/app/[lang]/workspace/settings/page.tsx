"use client";

import { WorkspaceLoading } from "../components/workspace-loading";
import { useTranslation } from "@/hooks/use-translation";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { useSearchParams } from "next/navigation";
import { MEGA_SPACING_TOKENS } from "@megaui/ui/tokens";
import { SettingsNav } from "./components/settings-nav";
import { ProfileForm } from "./components/profile-form";
import { AccountSecuritySection } from "./components/account-security-section";
import { AppearanceSection } from "./components/appearance-section";
import { BotGrantsSection } from "./components/bot-grants-section";
import { CodeReadmeEditor } from "@/app/[lang]/workspace/admin/code-readme/code-readme-editor";
import { NotificationsSection } from "./components/notifications-section";
import { ShortcutsSection } from "./components/shortcuts-section";
import { SshKeysSection } from "./components/ssh-keys-section";
import { TokensSection } from "./components/tokens-section";
import { parseSettingsSection } from "./settings-section";

function SettingsLoading() {
  const { t } = useTranslation();
  return (
    <main aria-busy="true" data-mega-settings="page">
      <WorkspaceLoading label={t.workspace.nav.loading} variant="page" />
    </main>
  );
}

// megaui-only (FS-92): wait for navigation before mounting actionable content.
function SettingsContent() {
  const { locale } = useTranslation();
  const searchParams = useSearchParams();
  if (searchParams === null) {
    return <SettingsLoading />;
  }
  if (searchParams.get("section") === "code-readme") redirect(`/${locale}/workspace/admin/code-readme`);
  const section = parseSettingsSection(searchParams.get("section"));
  const content = {
    profile: <ProfileForm />,
    "account-security": <AccountSecuritySection />,
    "ssh-keys": <SshKeysSection />,
    tokens: <TokensSection />,
    appearance: <AppearanceSection />,
    notifications: <NotificationsSection />,
    shortcuts: <ShortcutsSection />,
    "bot-grants": <BotGrantsSection />,
    "code-readme": <CodeReadmeEditor />,
  }[section];
  return <main data-mega-settings="page" style={{ display: "flex", gap: `calc(${MEGA_SPACING_TOKENS[8]} * 3)`, minHeight: 480, padding: `calc(${MEGA_SPACING_TOKENS[8]} * 3)` }}>
    <SettingsNav /><div style={{ flex: 1 }}>{content}</div>
  </main>;
}

export default function SettingsPage() {
  return <Suspense fallback={<SettingsLoading />}><SettingsContent /></Suspense>;
}
