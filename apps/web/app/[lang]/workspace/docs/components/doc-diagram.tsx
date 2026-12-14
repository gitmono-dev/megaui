"use client";
import { useEffect, useId, useState } from "react";
import { docWorkspaceLabels } from "@megaui/i18n";
import { useTranslation } from "@/hooks/use-translation";
import styles from "./doc-tools.module.css";

export function Mermaid({ source }: { source: string }) {
  const id = "mermaid" + useId().replace(/[^a-z0-9]/gi, "");
  const { locale, t } = useTranslation();
  const l = docWorkspaceLabels[locale];
  const [raw, setRaw] = useState(false);
  const [image, setImage] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    let stale = false;
    setImage("");
    setError(false);
    const timer = setTimeout(async () => {
      try {
        if (
          !source ||
          source.length > 25000 ||
          /%%\s*\{|^\s*---|(?:https?:|data:|javascript:|<\/?[a-z])/im.test(source)
        )
          throw new Error();
        const engine = (await import("mermaid")).default;
        if (stale) return;
        engine.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          suppressErrorRendering: true,
          htmlLabels: false,
          maxEdges: 500,
          maxTextSize: 25000,
          theme: "neutral",
        });
        const input = /^[\w ]+\s*--?>/.test(source) ? "flowchart TD\n" + source : source;
        const { svg } = await engine.render(id, input);
        if (!stale) setImage("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
      } catch {
        if (!stale) setError(true);
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [source, id]);
  return (
    <div className={styles.bar}>
      <button type="button" aria-pressed={raw} onClick={() => setRaw(!raw)}>
        {raw ? l.preview : l.source}
      </button>
      {error && <small role="alert">{t.workspace.docs.invalidExpression}</small>}
      {raw || error ? (
        <pre style={{ width: "100%", overflow: "auto" }}>{source}</pre>
      ) : image ? (
        <img
          alt={l.diagram}
          src={image}
          style={{ maxWidth: "100%", background: "white", margin: "auto", padding: 8 }}
        />
      ) : (
        t.workspace.docs.loading
      )}
    </div>
  );
}
