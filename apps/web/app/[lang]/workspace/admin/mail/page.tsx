"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useTranslation } from "@/hooks/use-translation";
import type { MailTestResult } from "@/lib/mail-test";
import { AdminRequestError, adminRequest } from "../components/admin-fetch";
import styles from "../admin.module.css";

type MailSettings = {
  configured: boolean;
  provider: string;
  hasPassword: boolean;
  host: string;
  port: number;
  secure: boolean;
  from: string;
  user: string;
};

function smtpFields(form: HTMLFormElement) {
  const data = new FormData(form);
  return {
    host: data.get("host"), port: Number(data.get("port")), secure: data.get("security") === "tls",
    from: data.get("from"), user: data.get("user"), password: data.get("password"),
  };
}

export default function MailServerPage() {
  const { t, locale } = useTranslation();
  const labels = t.workspace.admin.mail;
  const [settings, setSettings] = useState<MailSettings | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState<"load" | "failed" | "saved" | null>(null);
  const configForm = useRef<HTMLFormElement>(null);
  const [dirty, setDirty] = useState(false);
  const [sending, setSending] = useState(false);
  const [test, setTest] = useState<{ success: boolean; text: string; detail?: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const request = useCallback(async (method: "GET" | "PUT" | "DELETE", body?: unknown) => {
    setBusy(true);
    setTest(null);
    setMessage(null);
    try {
      const result = await adminRequest<MailSettings>(method, "system-admin/mail", body);
      setSettings(result);
      setDirty(false);
      setRevision(value => value + 1);
      if (method !== "GET") setMessage("saved");
    } catch {
      setMessage(method === "GET" ? "load" : "failed");
    } finally {
      setBusy(false);
    }
  }, []);

  async function sendTest(to: string) {
    const form = configForm.current;
    if (busy || sending || !form || (dirty && !form.reportValidity())) return;
    setSending(true);
    setMessage(null);
    setTest(null);
    try {
      const result = await adminRequest<MailTestResult>("POST", "system-admin/mail/test", {
        to, locale, settings: dirty ? smtpFields(form) : undefined,
      });
      if (result.success) {
        const provider = result.provider === "smtp" ? "SMTP" : "Resend";
        setTest({ success: true, text: labels.testAccepted.replace("{provider}", provider).replace("{to}", () => to) });
      } else {
        setTest({
          success: false,
          text: labels.testReasons[result.reason],
          detail: "detail" in result ? result.detail : undefined,
        });
      }
    } catch (error) {
      const text = error instanceof AdminRequestError
        ? error.status === 400 ? labels.testInvalid : error.message
        : labels.testNetwork;
      setTest({ success: false, text });
    } finally {
      setSending(false);
    }
  }

  useEffect(() => { void request("GET"); }, [request]);

  return (
    <main className={styles.pageMain} data-mega-admin="mail" aria-busy={busy}>
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>{t.workspace.admin.nav.mail}</h1>
          <p className={styles.pageSubtitle}>{labels.intro}</p>
        </div>
      </header>
      {message && (
        <div role="status" className={message === "saved" ? styles.alertSuccess : styles.alertError}>
          {labels[message]}
          {message === "load" && <button type="button" className={styles.btnGhost} onClick={() => void request("GET")}>{labels.retry}</button>}
        </div>
      )}
      {settings && (
        <form className={styles.card} key={revision} ref={configForm} inert={sending || busy}
          onChange={event => {
            const fields = smtpFields(event.currentTarget);
            setDirty(Boolean(fields.password) || fields.host !== settings.host || fields.port !== settings.port
              || fields.secure !== settings.secure || fields.from !== settings.from || fields.user !== settings.user);
            setTest(null);
            setMessage(null);
          }}
          onSubmit={event => {
            event.preventDefault();
            void request("PUT", smtpFields(event.currentTarget));
          }}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>{labels.mode}</h2>
            <span className={styles.badge}>{settings.configured ? labels.override : labels.environment + " · " + settings.provider.toUpperCase()}</span>
          </div>
          <div className={styles.formGrid}>
            <label className={styles.field}><span className={styles.fieldLabel}>{labels.host}</span>
              <input className={styles.input} name="host" defaultValue={settings.host} placeholder="smtp.example.com" required />
            </label>
            <label className={styles.field}><span className={styles.fieldLabel}>{labels.port}</span>
              <input className={styles.input} name="port" type="number" min={1} max={65535} defaultValue={settings.port} required />
            </label>
            <label className={styles.field}><span className={styles.fieldLabel}>{labels.security}</span>
              <select className={styles.select} name="security" defaultValue={settings.secure ? "tls" : "starttls"}>
                <option value="starttls">STARTTLS</option>
                <option value="tls">TLS</option>
              </select>
            </label>
          </div>
          <div className={styles.formGrid}>
            <label className={styles.field}><span className={styles.fieldLabel}>{labels.from}</span>
              <input type="email" className={styles.input} name="from" defaultValue={settings.from} required />
            </label>
            <label className={styles.field}><span className={styles.fieldLabel}>{labels.user}</span>
              <input className={styles.input} name="user" autoComplete="off" defaultValue={settings.user} />
            </label>
            <label className={styles.field}><span className={styles.fieldLabel}>{labels.password}</span>
              <input className={styles.input} name="password" type="password" autoComplete="new-password" placeholder={settings.hasPassword ? labels.unchanged : ""} />
            </label>
          </div>
          <div className={styles.rowActions}>
            <button className={styles.btnPrimary} disabled={busy} type="submit">{labels.save}</button>
            {settings.configured && <button className={styles.btnGhost} disabled={busy} type="button" onClick={() => {
              if (window.confirm(labels.confirm)) void request("DELETE");
            }}>{labels.reset}</button>}
          </div>
        </form>
      )}
      {settings && (
        <form className={styles.card} aria-busy={sending} onSubmit={event => {
          event.preventDefault();
          const to = String(new FormData(event.currentTarget).get("to") ?? "").trim();
          void sendTest(to);
        }}>
          <h2 className={styles.cardTitle}>{labels.testTitle}</h2>
          <p className={styles.cardDesc}>{dirty ? labels.testDraft : labels.testCurrent}</p>
          <div className={styles.mailTestRow}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{labels.testTo}</span>
              <input className={styles.input} type="email" name="to" autoComplete="email" required maxLength={254}
                placeholder="name@example.com" disabled={busy || sending} onChange={() => setTest(null)} />
            </label>
            <button type="submit" className={styles.btnPrimary} disabled={busy || sending}>
              {sending ? labels.testSending : labels.testSend}
            </button>
          </div>
          {test && (
            <div className={test.success ? styles.alertSuccess : styles.alertError}
              role={test.success ? "status" : "alert"} style={{ overflowWrap: "anywhere" }}>
              {!test.success && <strong>{labels.testFailed} · </strong>}
              {test.text}
              {test.detail && <div className={styles.mono}>{test.detail}</div>}
            </div>
          )}
        </form>
      )}
    </main>
  );
}
