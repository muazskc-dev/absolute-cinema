import { createHash, randomBytes, randomUUID } from "node:crypto";

/** Database uuids travel as `prefix_<32 hex>` so every wire id matches the protocol's id schemas. */
export const wire = (prefix: string, uuid: string): string => `${prefix}_${uuid.replaceAll("-", "")}`;

export function unwire(prefix: string, id: string): string | null {
  const m = new RegExp(`^${prefix}_([0-9a-f]{32})$`).exec(id);
  if (!m) return null;
  const h = m[1]!;
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Opaque 224-bit secret (the protocol caps ids at 64 chars); only its SHA-256 is stored. */
export const newSecret = (prefix: string): string => `${prefix}_${randomBytes(28).toString("hex")}`;
export const hashSecret = (secret: string): Buffer => createHash("sha256").update(secret).digest();

export const newMediaId = (): string => `md_${randomUUID().replaceAll("-", "")}`;
export const iso = (value: Date | string): string => new Date(value).toISOString();
