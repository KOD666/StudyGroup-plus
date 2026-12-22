/**
 * Content Security Policy (CSP) helpers with per-request cryptographic nonces.
 *
 * Architecture notes (verified against installed Next.js 15.5.31 & @clerk/nextjs 7.9.4):
 * - Next.js 15 (`get-script-nonce-from-header.js`) extracts the nonce from the request's
 *   `Content-Security-Policy` header (`script-src` / `default-src`) matching
 *   `/^[A-Za-z0-9+/_-]+={0,2}$/`, then attaches it to bootstrap, preinit, and Flight scripts.
 * - Clerk v7 (`ClerkProvider` with `dynamic` + `nonce`) reads `X-Nonce` / `Content-Security-Policy`
 *   in `DynamicClerkScripts` and attaches `nonce` to `<script data-clerk-js-script>` and
 *   client-loaded Clerk scripts.
 * - `'strict-dynamic'` propagates trust from nonced scripts to dynamically injected child
 *   scripts (Next.js lazy chunks, Clerk UI / Turnstile, Google GSI & Google Picker scripts
 *   in `lib/google-drive.ts`), while keeping host allowlists as CSP Level 2 fallbacks.
 * - `'unsafe-inline'` is removed from `script-src` (retained only in `style-src` for
 *   React inline styles, Excalidraw, Framer Motion, and Clerk UI).
 */

const CSP_NONCE_REGEX = /^[A-Za-z0-9+/_-]+={0,2}$/;

/**
 * Generates a 128-bit cryptographically random base64 nonce using Web Crypto API
 * (compatible with both Edge middleware and Node.js runtimes).
 */
export function generateCspNonce(): string {
  const randomBytes = new Uint8Array(16);
  crypto.getRandomValues(randomBytes);
  const binary = Array.from(randomBytes, (byte) =>
    String.fromCharCode(byte)
  ).join("");
  return btoa(binary);
}

/**
 * Computes allowed LiveKit WebSocket and HTTP/HTTPS connect sources from env and dev defaults.
 */
export function getLiveKitConnectSources(
  isDev: boolean = process.env.NODE_ENV !== "production"
): string[] {
  const sources = new Set<string>([
    "https://*.livekit.cloud",
    "wss://*.livekit.cloud",
  ]);

  if (isDev) {
    sources.add("ws://127.0.0.1:7880");
    sources.add("wss://127.0.0.1:7880");
    sources.add("http://127.0.0.1:7880");
    sources.add("ws://localhost:7880");
    sources.add("wss://localhost:7880");
    sources.add("http://localhost:7880");
  }

  const livekitUrl = process.env.LIVEKIT_URL?.trim();
  if (livekitUrl) {
    try {
      const parsed = new URL(livekitUrl);
      if (parsed.host) {
        sources.add(`${parsed.protocol}//${parsed.host}`);
        if (parsed.protocol === "wss:") {
          sources.add(`https://${parsed.host}`);
        } else if (parsed.protocol === "https:") {
          sources.add(`wss://${parsed.host}`);
        } else if (parsed.protocol === "ws:") {
          sources.add(`http://${parsed.host}`);
        } else if (parsed.protocol === "http:") {
          sources.add(`ws://${parsed.host}`);
        }
      }
    } catch {
      // Ignore malformed LIVEKIT_URL
    }
  }

  return Array.from(sources);
}

export interface BuildCspHeaderOptions {
  nonce: string;
  isDev?: boolean;
}

/**
 * Builds the per-request Content-Security-Policy header string without `'unsafe-inline'` scripts.
 */
export function buildCspHeader({
  nonce,
  isDev = process.env.NODE_ENV !== "production",
}: BuildCspHeaderOptions): string {
  if (!nonce || !CSP_NONCE_REGEX.test(nonce)) {
    throw new Error("Invalid CSP nonce format");
  }

  const liveKitConnectSources = getLiveKitConnectSources(isDev).join(" ");
  const devScriptEval = isDev ? "'unsafe-eval' " : "";

  return `
    default-src 'self';
    script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ${devScriptEval}'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com https://*.protect.clerk.com https://accounts.google.com https://apis.google.com https://www.gstatic.com;
    worker-src 'self' blob: https://cdn.jsdelivr.net https://challenges.cloudflare.com;
    child-src 'self' blob: https://challenges.cloudflare.com https://*.protect.clerk.com https://*.clerk.accounts.dev https://*.clerk.com;
    style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
    img-src 'self' blob: data: https: https://*.clerk.accounts.dev https://*.clerk.com https://img.clerk.com https://images.clerk.dev https://*.youtube.com https://i.ytimg.com;
    font-src 'self' data: https://fonts.gstatic.com https://esm.sh;
    connect-src 'self' ${liveKitConnectSources} https://cdn.jsdelivr.net https://storage.googleapis.com https://*.clerk.accounts.dev https://*.clerk.com https://*.protect.clerk.com:* https://clerk-telemetry.com https://challenges.cloudflare.com https://*.backblazeb2.com https://*.r2.cloudflarestorage.com https://*.amazonaws.com https://accounts.google.com https://www.googleapis.com https://oauth2.googleapis.com https://*.googleusercontent.com https://esm.sh;
    media-src 'self' blob: data: https:;
    frame-src 'self' blob: https://*.backblazeb2.com https://*.r2.cloudflarestorage.com https://*.amazonaws.com https://www.youtube.com https://*.youtube.com https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com https://*.protect.clerk.com https://accounts.google.com https://docs.google.com https://drive.google.com;
    frame-ancestors 'self';
    object-src 'none';
    base-uri 'self';
    form-action 'self' https://*.clerk.accounts.dev https://*.clerk.com;
  `
    .replace(/\s{2,}/g, " ")
    .trim();
}
