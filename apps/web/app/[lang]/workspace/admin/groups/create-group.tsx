"use client";

import { useState } from "react";

export function CreateGroupForm() {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState(false);

  return (
    <form onSubmit={async event => {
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
    }}>
      <input aria-label="Group name" onChange={event => setName(event.target.value)} value={name} />
      <button type="submit">Create group</button>
      {error ? <p role="alert">{error}</p> : null}
      {created ? <p>Created</p> : null}
    </form>
  );
}
