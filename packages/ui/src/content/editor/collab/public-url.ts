/** Request-time override supplied by the web layout. Builds keep the standalone default. */
export function resolveCollabPublicUrl(
  env?: { NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL?: string },
): string | null {
  if (!env && typeof document !== "undefined") {
    const url = document.documentElement.dataset.collabUrl;
    if (url === "/collab") {
      const socket = new URL(url, document.location.href);
      socket.protocol = socket.protocol === "https:" ? "wss:" : "ws:";
      return socket.href;
    }
    if (url) return url;
  }
  return (env ? env.NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL : process.env.NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL)?.trim() || null;
}
