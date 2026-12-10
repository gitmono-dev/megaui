// megaui-only: the notice shown instead of a code-admin page when `requireSystemCodeAdmin`
// refuses (non-Feishu sign-in, not a Mega2 admin) or Mega2 cannot be reached, so a Server
// Component renders a clear message rather than failing the whole page with a 500.
import { MegaError } from "@megaui/engine";
import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import {
  CodeAdminApiUnavailableError,
  Mega2CodeAdminRequiredError,
  Mega2CodeAdminUnavailableError,
} from "@/lib/adapter/mega2/code-gate";

import styles from "../admin.module.css";

/**
 * The notice for a code-gate refusal or a Mega2 failure, or `null` for any other error,
 * which the page rethrows (a database failure must not read as "Mega2 is unreachable").
 */
export function codeGateMessage(error: unknown, locale: SupportedLocale): string | null {
  const text = getTranslation(locale).workspace.admin.codeAdmins;
  if (error instanceof Mega2CodeAdminUnavailableError) return text.feishuOnly;
  if (error instanceof Mega2CodeAdminRequiredError) return text.notCodeAdmin;
  if (error instanceof CodeAdminApiUnavailableError || error instanceof MegaError) return text.unavailable;
  return null;
}

export function CodeGateNotice({
  title,
  dataAdmin,
  message,
}: {
  readonly title: string;
  readonly dataAdmin: string;
  readonly message: string;
}) {
  return (
    <main className={styles.pageMain} data-mega-admin={dataAdmin}>
      <header className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>{title}</h1>
      </header>
      <p className={styles.alertWarn} data-mega-admin="code-gate-notice" role="alert">{message}</p>
    </main>
  );
}
