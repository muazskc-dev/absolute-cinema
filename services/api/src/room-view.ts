import type { PlaybackTimeline, ProposedMedia, Room } from "@absolute-cinema/protocol";

import type { Queryable } from "./db";
import { iso, wire } from "./ids";

export async function roomView(q: Queryable, roomUuid: string): Promise<Room | null> {
  const r = (
    await q.query(
      "select id, host_id, name, status, keep_in_sync, created_at, expires_at from rooms where id = $1",
      [roomUuid],
    )
  ).rows[0];
  if (!r) return null;
  const members = (
    await q.query(
      `select u.id, u.display_name, m.role from room_members m
       join users u on u.id = m.user_id where m.room_id = $1 order by m.joined_at, u.id`,
      [roomUuid],
    )
  ).rows;
  return {
    id: wire("rm", r.id),
    name: r.name,
    status: r.status,
    hostId: wire("usr", r.host_id),
    keepInSync: r.keep_in_sync,
    createdAt: iso(r.created_at),
    expiresAt: iso(r.expires_at),
    members: members.map((m) => ({
      userId: wire("usr", m.id),
      displayName: m.display_name,
      role: m.role,
    })),
  };
}

export async function readTimeline(
  q: Queryable,
  roomUuid: string,
): Promise<{ timeline: PlaybackTimeline; media: ProposedMedia | null } | null> {
  const r = (
    await q.query(
      `select media_id, anchor_position, anchor_server_time::float8 as anchor_server_time,
              playback_rate, paused, revision::int as revision, controller_id, media_descriptor
       from room_timeline_snapshots where room_id = $1`,
      [roomUuid],
    )
  ).rows[0];
  if (!r) return null;
  return {
    timeline: {
      mediaId: r.media_id,
      anchorPosition: r.anchor_position,
      anchorServerTime: r.anchor_server_time,
      playbackRate: r.playback_rate,
      paused: r.paused,
      revision: r.revision,
      controllerId: r.controller_id ? wire("usr", r.controller_id) : null,
    },
    media: r.media_id && r.media_descriptor ? { ...r.media_descriptor, mediaId: r.media_id } : null,
  };
}
