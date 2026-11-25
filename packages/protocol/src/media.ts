import { z } from "zod";

import { MediaId, Seconds } from "./common";

const sizeBytes = z.int().nonnegative();

/**
 * Same-media handshake. The server stores only this descriptor: never the file,
 * a local path, or a raw URL.
 */
export const MediaDescriptor = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("local"),
    name: z.string().min(1).max(255),
    sizeBytes,
    durationSec: Seconds.optional(),
    /** Sampled fingerprint: first 4 MiB + last 4 MiB + size. */
    fingerprint: z.string().min(1).max(128),
    /** Opt-in full SHA-256. */
    sha256: z.string().length(64).optional(),
  }),
  z.strictObject({
    kind: z.literal("url"),
    /** Hash of the normalized URL; credentials never leave the client. */
    urlHash: z.string().min(1).max(128),
    sizeBytes: sizeBytes.optional(),
    durationSec: Seconds.optional(),
    etag: z.string().max(256).optional(),
    lastModified: z.string().max(64).optional(),
  }),
]);
export type MediaDescriptor = z.infer<typeof MediaDescriptor>;

/** A descriptor the server accepted and gave an id. */
export const ProposedMedia = z.intersection(
  MediaDescriptor,
  z.object({ mediaId: MediaId }),
);
export type ProposedMedia = z.infer<typeof ProposedMedia>;

export const MediaTrack = z.strictObject({
  id: z.int().nonnegative(),
  type: z.enum(["video", "audio", "sub"]),
  lang: z.string().max(16).optional(),
  title: z.string().max(200).optional(),
});
export type MediaTrack = z.infer<typeof MediaTrack>;
