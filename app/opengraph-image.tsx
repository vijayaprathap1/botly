import { ImageResponse } from "next/og";

export const alt = "Botly: customer support that knows your business, in your customers' language";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The card shown when a Botly link is shared on WhatsApp, LinkedIn or X. */
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "linear-gradient(135deg, #042f2e 0%, #09495a 100%)", color: "#fff", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <svg width="64" height="64" viewBox="0 0 512 512">
            <rect width="512" height="512" rx="116" fill="#12b5a3" />
            <g transform="translate(256 256) scale(.92) translate(-280 -295)">
              <path d="M146 120A24 24 0 0 1 170 96H194A24 24 0 0 1 218 120V430L146 494Z" fill="#fff" />
              <circle cx="296" cy="312" r="88" fill="none" stroke="#fff" strokeWidth="60" />
              <circle cx="296" cy="312" r="30" fill="#ffb52e" />
            </g>
          </svg>
          <div style={{ fontSize: 40, fontWeight: 700 }}>Botly</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2, maxWidth: 980 }}>Customer support that knows your business</div>
          <div style={{ fontSize: 28, color: "#99f6e4", maxWidth: 980 }}>Answers in English, Tamil and Hindi, plus Hinglish and Tanglish. Sends you the leads.</div>
        </div>
        <div style={{ display: "flex", gap: 12, fontSize: 24, color: "#5eead4" }}>
          <div style={{ display: "flex", padding: "8px 16px", borderRadius: 999, border: "1px solid #0f766e" }}>Free plan · no card needed</div>
          <div style={{ display: "flex", padding: "8px 16px", borderRadius: 999, border: "1px solid #0f766e" }}>One line to install</div>
        </div>
      </div>
    ),
    size,
  );
}
