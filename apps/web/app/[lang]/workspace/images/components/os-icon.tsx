"use client";

import { Box, Monitor } from "lucide-react";

interface OsIconProps {
  os: string;
  className?: string;
}

/** Crisp Linux/OS glyph matching OCI platform badges. */
export function OsIcon({ os, className }: OsIconProps) {
  const normalized = os.toLowerCase();
  if (normalized === "linux") {
    return (
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={className}
      >
        <path d="M12 3c-2.2 0-3.6 1.7-3.6 4.2 0 1.4.4 2.4.1 3.4-.5 1.4-2.1 2.7-2.5 5-.3 1.8.8 3.2 2.4 3.4h7.2c1.6-.2 2.7-1.6 2.4-3.4-.4-2.3-2-3.6-2.5-5-.3-1 .1-2 .1-3.4C15.6 4.7 14.2 3 12 3Z" />
        <circle cx="10.4" cy="7.2" r="0.6" fill="currentColor" stroke="none" />
        <circle cx="13.6" cy="7.2" r="0.6" fill="currentColor" stroke="none" />
        <path d="M10.8 9.2c.7.5 1.7.5 2.4 0" />
        <path d="M9.5 13.2c-.6 1.6-.2 3.8 2.5 3.8s3.1-2.2 2.5-3.8" />
        <path d="M7.5 19.8 9.4 19M16.5 19.8 14.6 19" />
      </svg>
    );
  }
  if (normalized === "windows") {
    return <Monitor size={15} aria-hidden="true" className={className} />;
  }
  return <Box size={15} aria-hidden="true" className={className} />;
}
