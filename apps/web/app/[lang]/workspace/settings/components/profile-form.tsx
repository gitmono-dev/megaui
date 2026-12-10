"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@megaui/ui";
import { megaGet, megaPost } from "@megaui/ui/query";
import { MEGA_TOKENS } from "@megaui/ui/tokens";

import { useTranslation } from "@/hooks/use-translation";
import { authClient } from "@/lib/auth-client";
import { selfDisplayName } from "@/lib/self-display-name";
import { fieldStyle, SettingsCard, SettingsToast } from "./settings-primitives";
import styles from "./profile-form.module.css";

type ProfilePrefs = {
  username: string;
  bio: string;
};

function ensureAuthSuccess(result: unknown, fallback: string): void {
  if (result && typeof result === "object" && "error" in result && result.error) {
    const error = result.error as { message?: string };
    throw new Error(error.message || fallback);
  }
}

function safeAvatarSource(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

type UploadApiErrorCode =
  | "UPLOAD_NO_FILE"
  | "UPLOAD_FILE_TOO_LARGE"
  | "UPLOAD_INVALID_TYPE"
  | "UPLOAD_INVALID_TYPE_AVATAR"
  | "UPLOAD_INVALID_EXTENSION"
  | "UPLOAD_FAILED"
  | "UPLOAD_FORBIDDEN_KEY";

class AvatarUploadError extends Error {
  readonly code: UploadApiErrorCode;
  constructor(code: UploadApiErrorCode, message?: string) {
    super(message || code);
    this.name = "AvatarUploadError";
    this.code = code;
  }
}

async function uploadAvatarFile(file: File): Promise<string> {
  const body = new FormData();
  body.append("file", file);
  body.append("purpose", "avatar");
  const response = await fetch("/api/upload?purpose=avatar", {
    method: "POST",
    body,
    credentials: "include",
  });
  const json = (await response.json()) as {
    data?: { url?: string };
    error?: { code?: string; message?: string };
  };
  if (!response.ok || !json.data?.url) {
    const raw = json.error?.code || "UPLOAD_FAILED";
    const code = (raw === "UPLOAD_INVALID_TYPE" ? "UPLOAD_INVALID_TYPE_AVATAR" : raw) as UploadApiErrorCode;
    throw new AvatarUploadError(code, json.error?.message);
  }
  return json.data.url;
}

/**
 * A Feishu session: its `get-session` projection carries `user.displayName` (FSL-181), the
 * same single source `selfDisplayName` reads. Feishu owns that user's name and avatar.
 */
function isFeishuSessionUser(user: unknown): boolean {
  return typeof (user as { displayName?: unknown } | undefined)?.displayName === "string";
}

// FSL-132: legacy users edit their own name, avatar and bio. A Feishu user's name and
// avatar are synced from Feishu (the Feishu auth instance has no update-user endpoint), so
// for them the name is read-only, the avatar controls are hidden, and Save writes the bio only.
export function ProfileForm() {
  const { t } = useTranslation();
  const text = t.workspace.settings.profile;
  const uploadApiErrors = t.upload.apiErrors;
  const queryClient = useQueryClient();
  const session = authClient.useSession();
  const prefs = useQuery({ queryKey: ["mega", "profile-prefs"], queryFn: () => megaGet<ProfilePrefs>("profile-prefs") });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [bio, setBio] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const profileModeReady = prefs.data !== undefined;
  const feishuSynced = isFeishuSessionUser(session.data?.user);

  function mapAvatarUploadError(reason: unknown): string {
    if (reason instanceof AvatarUploadError) {
      const template =
        reason.code === "UPLOAD_FILE_TOO_LARGE"
          ? uploadApiErrors.UPLOAD_FILE_TOO_LARGE.replace("{maxMb}", "1")
          : reason.code in uploadApiErrors
            ? uploadApiErrors[reason.code as keyof typeof uploadApiErrors]
            : null;
      if (template) return template;
    }
    return reason instanceof Error ? reason.message : text.avatarSaveError;
  }

  // FSL-182: the name input starts from `selfDisplayName` (raw, not trimmed). The user id
  // stays a dependency, so switching to another account re-initialises the form and drops
  // an unsaved edit even when both accounts share the same display name.
  const selfName = selfDisplayName(session.data?.user);
  useEffect(() => {
    if (session.data?.user) {
      setName(selfDisplayName(session.data.user) ?? "");
    }
  }, [session.data?.user?.id, selfName]);
  // Sync avatar from session only when the server reports a concrete URL.
  // Avoid wiping a just-uploaded preview if the client session briefly lags
  // with `image: null` after updateUser.
  useEffect(() => {
    const image = session.data?.user?.image;
    if (typeof image === "string" && image.length > 0) {
      setAvatarUrl(image);
    }
  }, [session.data?.user?.image]);
  useEffect(() => {
    if (prefs.data) setBio(prefs.data.bio);
  }, [prefs.data]);

  const save = useMutation({
    mutationFn: async () => {
      if (!profileModeReady) throw new Error(text.saveError);
      if (bio.length > 280) throw new Error(text.bioTooLong);
      if (!feishuSynced) {
        const trimmedName = name.trim();
        if (!trimmedName || trimmedName.length > 60) throw new Error(text.displayNameRequired);
        const userResult = await authClient.updateUser({ name: trimmedName });
        ensureAuthSuccess(userResult, text.saveError);
      }
      return megaPost<ProfilePrefs>("profile-prefs", { bio });
    },
    onSuccess: () => {
      setError(null);
      setToast(text.saveSuccess);
      void queryClient.invalidateQueries({ queryKey: ["mega", "profile-prefs"] });
    },
    onError: (reason) => {
      setToast(null);
      setError(reason instanceof Error ? reason.message : text.saveError);
    },
  });

  const uploadAvatar = useMutation({
    mutationFn: async (file: File) => {
      if (!profileModeReady) throw new Error(text.avatarSaveError);
      const url = await uploadAvatarFile(file);
      const userResult = await authClient.updateUser({ image: url });
      ensureAuthSuccess(userResult, text.avatarSaveError);
      return url;
    },
    onSuccess: (url) => {
      setAvatarUrl(url);
      setError(null);
      setToast(text.avatarSaveSuccess);
    },
    onError: (reason) => {
      setToast(null);
      setError(mapAvatarUploadError(reason));
    },
  });

  const removeAvatar = useMutation({
    mutationFn: async () => {
      const result = await authClient.updateUser({ image: null });
      ensureAuthSuccess(result, text.avatarSaveError);
    },
    onSuccess: () => {
      setAvatarUrl("");
      setError(null);
      setToast(text.avatarSaveSuccess);
    },
    onError: (reason) => {
      setToast(null);
      setError(reason instanceof Error ? reason.message : text.avatarSaveError);
    },
  });

  return (
    <SettingsCard>
      <h1 style={{ marginTop: 0 }}>{text.title}</h1>
      <p style={{ color: MEGA_TOKENS.muted }}>{text.subtitle}</p>
      {toast ? <SettingsToast tone="success">{toast}</SettingsToast> : null}
      {error ? <SettingsToast tone="error">{error}</SettingsToast> : null}
      <div className={styles.layout}>
        <form
          data-mega-settings="profile-form"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
          className={styles.form}
        >
          <label>
            {text.displayName}
            <input
              aria-describedby={feishuSynced ? "profile-name-feishu-hint" : undefined}
              aria-readonly={feishuSynced || undefined}
              data-mega-settings="field-display-name"
              disabled={!profileModeReady}
              onChange={(event) => setName(event.target.value)}
              readOnly={feishuSynced}
              style={fieldStyle}
              value={name}
            />
            {feishuSynced ? (
              <small data-mega-settings="feishu-synced-hint" id="profile-name-feishu-hint" style={{ color: MEGA_TOKENS.muted }}>{text.feishuSyncedHint}</small>
            ) : null}
          </label>
          <label>
            {text.username}
            <input aria-describedby="profile-username-hint" className={styles.username} data-mega-settings="field-username" readOnly style={fieldStyle} value={prefs.data?.username ?? ""} />
            <small id="profile-username-hint" style={{ color: MEGA_TOKENS.muted }}>{text.usernameHint}</small>
          </label>
          <label>
            {text.bio}
            <textarea
              data-mega-settings="field-bio"
              maxLength={281}
              onChange={(event) => setBio(event.target.value)}
              rows={4}
              style={fieldStyle}
              value={bio}
            />
            <small style={{ color: MEGA_TOKENS.muted }}>{bio.length}/280</small>
          </label>
          <button data-mega-settings="save" disabled={!profileModeReady || save.isPending} type="submit">
            {save.isPending ? text.saving : text.save}
          </button>
        </form>
        <aside className={styles.avatarSection}>
          <h2>{text.avatarTitle}</h2>
          <div className={styles.avatarFrame}>
            {safeAvatarSource(avatarUrl) ? (
              <img alt="" className={styles.avatarImage} data-mega-settings="avatar-preview" src={safeAvatarSource(avatarUrl)} />
            ) : (
              <div aria-hidden="true" className={styles.avatarFallback}>{(name.trim() || prefs.data?.username || "?").slice(0, 1).toUpperCase()}</div>
            )}
            {feishuSynced ? null : <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className={styles.avatarEdit} data-mega-settings="avatar-edit" disabled={!profileModeReady || uploadAvatar.isPending || removeAvatar.isPending} type="button">
                  <Pencil size={15} aria-hidden="true" />{text.avatarEdit}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className={styles.avatarMenu}>
                <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>{text.avatarUploadCta}</DropdownMenuItem>
                <DropdownMenuItem disabled={!avatarUrl} onSelect={() => removeAvatar.mutate()}>{text.avatarRemove}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>}
          </div>
          {feishuSynced ? <small data-mega-settings="feishu-avatar-hint" style={{ color: MEGA_TOKENS.muted }}>{text.feishuAvatarHint}</small> : <input
            accept="image/jpeg,image/png,image/gif,image/webp,image/svg+xml,image/bmp"
            aria-label={text.avatarUploadCta}
            className={styles.fileInput}
            data-mega-settings="avatar-file-input"
            disabled={!profileModeReady || uploadAvatar.isPending || removeAvatar.isPending}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) uploadAvatar.mutate(file);
              event.target.value = "";
            }}
            ref={fileInputRef}
            type="file"
          />}
        </aside>
      </div>
    </SettingsCard>
  );
}
