"use client";

import { useState } from "react";
import styles from "../admin.module.css";

export function CreateGroupForm() {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState(false);

  return (
    <form
      style={{ alignItems: "center", display: "flex", flexWrap: "wrap", gap: 8 }}
      onSubmit={async event => {
        event.preventDefault();
        const response = await fetch("/api/mega/system-admin/groups/create", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, operationId: crypto.randomUUID() }),
        });
        if (!response.ok) {
          setError(String(response.status));
          return;
        }
        setCreated(true);
        setError(null);
      }}
    >
      <input aria-label="Group name" className={styles.input} onChange={event => setName(event.target.value)} value={name} />
      <button className={styles.btnPrimary} type="submit">Create group</button>
      {error ? <p className={styles.alertError} role="alert">{error}</p> : null}
      {created ? <p className={styles.alertSuccess}>Created</p> : null}
    </form>
  );
}
