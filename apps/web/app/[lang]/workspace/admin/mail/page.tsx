"use client";

import { useCallback, useEffect, useState } from "react";

import { useTranslation } from "@/hooks/use-translation";
import { adminRequest } from "../components/admin-fetch";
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

export default function MailServerPage() {
  const { t } = useTranslation();
  const labels = t.workspace.admin.mail;
  const [settings, setSettings] = useState<MailSettings | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState<"load" | "failed" | "saved" | null>(null);
  const [revision, setRevision] = useState(0);
  const request = useCallback(async (method: "GET" | "PUT" | "DELETE", body?: unknown) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await adminRequest<MailSettings>(method, "system-admin/mail", body);
      setSettings(result);
      setRevision(value => value + 1);
      if (method !== "GET") setMessage("saved");
    } catch {
      setMessage(method === "GET" ? "load" : "failed");
    } finally {
      setBusy(false);
    }
  }, []);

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
        <form className={styles.card} key={revision} onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void request("PUT", {
            host: data.get("host"), port: Number(data.get("port")), secure: data.get("security") === "tls",
            from: data.get("from"), user: data.get("user"), password: data.get("password"),
          });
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
    </main>
  );
}
