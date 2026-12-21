import type { NextConfig } from "next";

// Added Google Identity Services, Google APIs/Picker, Drive download, and Excalidraw asset origins:
// - script-src: https://accounts.google.com, https://apis.google.com, https://www.gstatic.com
// - font-src: https://esm.sh (Excalidraw default font/asset fallback CDN)
// - connect-src: https://accounts.google.com, https://www.googleapis.com, https://oauth2.googleapis.com, https://*.googleusercontent.com, https://esm.sh
// - frame-src: https://accounts.google.com, https://docs.google.com, https://drive.google.com
function getLiveKitConnectSources(): string[] {
  const sources = new Set<string>([
    "https://*.livekit.cloud",
    "wss://*.livekit.cloud",
  ]);

  if (process.env.NODE_ENV !== "production") {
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

const liveKitConnectSources = getLiveKitConnectSources().join(" ");
const devScriptEval =
  process.env.NODE_ENV !== "production" ? "'unsafe-eval' " : "";

const cspHeader = `
  default-src 'self';
  script-src 'self' ${devScriptEval}'wasm-unsafe-eval' 'unsafe-inline' blob: https://cdn.jsdelivr.net https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com https://*.protect.clerk.com https://accounts.google.com https://apis.google.com https://www.gstatic.com;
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

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/backgrounds/(.*)",
        headers: [
          {
            key: "Access-Control-Allow-Origin",
            value: "*",
          },
          {
            key: "Cross-Origin-Resource-Policy",
            value: "cross-origin",
          },
        ],
      },
      {
        source: "/(.*)",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "Content-Security-Policy",
            value: cspHeader,
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), display-capture=(self)",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
