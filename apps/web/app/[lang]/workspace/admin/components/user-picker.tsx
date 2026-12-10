"use client";

// megaui-only: a searchable picker over `GET /api/mega/system-admin/users?q=` so admins
// choose people by name or email instead of typing raw `fs_<id>` principals.
import { useEffect, useId, useState } from "react";

import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import styles from "../admin.module.css";
import { adminRequest } from "./admin-fetch";

export interface PickerUser {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly feishuBound: boolean;
  readonly mega2Principal: string | null;
}

const SEARCH_DELAY_MS = 250;

export function UserPicker({
  locale,
  onSelect,
  excludePrincipals = [],
  disabled = false,
  label,
}: {
  readonly locale: SupportedLocale;
  readonly onSelect: (user: PickerUser) => void;
  readonly excludePrincipals?: readonly string[];
  readonly disabled?: boolean;
  readonly label?: string;
}) {
  const text = getTranslation(locale).workspace.admin.userPicker;
  const inputId = useId();
  const listId = `${inputId}-results`;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly PickerUser[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      adminRequest<{ users: readonly PickerUser[] }>("GET", `system-admin/users?limit=10&q=${encodeURIComponent(q)}`)
        .then(data => { if (!cancelled) setResults(data.users); })
        .catch(() => { if (!cancelled) setResults([]); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const excluded = new Set(excludePrincipals);
  const visible = results.filter(user => !user.mega2Principal || !excluded.has(user.mega2Principal));

  return (
    <div className={styles.picker} data-mega-admin="user-picker">
      <label className={styles.fieldLabel} htmlFor={inputId}>{label ?? text.label}</label>
      <input
        aria-controls={listId}
        aria-expanded={query.trim() !== ""}
        className={styles.input}
        data-mega-admin="user-picker-input"
        disabled={disabled}
        id={inputId}
        onChange={event => setQuery(event.target.value)}
        placeholder={text.placeholder}
        role="combobox"
        type="search"
        value={query}
      />
      {query.trim() ? (
        <ul className={styles.pickerResults} id={listId} role="listbox">
          {searching ? <li className={styles.muted} role="status">{text.searching}</li> : null}
          {!searching && visible.length === 0 ? <li className={styles.muted}>{text.noResults}</li> : null}
          {visible.map(user => (
            <li key={user.id} role="option" aria-selected={false}>
              <button
                aria-label={text.select.replace("{name}", user.name)}
                className={styles.pickerOption}
                data-mega-admin="user-picker-option"
                data-user-id={user.id}
                disabled={disabled || !user.mega2Principal}
                onClick={() => {
                  onSelect(user);
                  setQuery("");
                  setResults([]);
                }}
                type="button"
              >
                <span>{user.name} <span className={styles.muted}>{user.email}</span></span>
                <span className={`${styles.mono} ${styles.muted}`}>{user.mega2Principal ?? text.noPrincipal}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
