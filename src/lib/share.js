export const SHARE_PREFIX = "#share=";

export function encodeShareData(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));

  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function decodeShareData(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "="));

  return JSON.parse(
    new TextDecoder().decode(
      Uint8Array.from(binary, c => c.charCodeAt(0))
    )
  );
}

export async function publishToSheets(data) {
  const response = await fetch("/api/bills", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(data)
  });

  const result = await response.json();

  if (!response.ok || !result.ok) {
    throw new Error(result.error || "Gagal menyimpan tagihan");
  }

  return result.id;
}

export async function fetchFromSheets(id) {
  const response = await fetch(
    `/api/bills/${encodeURIComponent(id)}`
  );

  const result = await response.json();

  if (!response.ok || !result.ok) {
    throw new Error(result.error || "Gagal mengambil tagihan");
  }

  return result.data;
}