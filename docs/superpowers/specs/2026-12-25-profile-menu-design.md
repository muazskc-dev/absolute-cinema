# Profile menu

Hovering or focusing the top-bar avatar shows the name and "Edit profile"; clicking opens a panel to rename yourself, with a link to Settings.

- **Server:** `POST /v1/me/name` `{displayName}` (trimmed, 1-40, strict body, 10 per hour per token). Updates `users.display_name` for the caller only; identity and token are unchanged, so rooms are kept. Loaded rooms the user is in get a new `room.member.updated {userId, displayName}` event (no "joined" toast). Chat history and room detail read the name by join, so they follow.
- **Client:** `renameMe` calls the endpoint, then rewrites the `device` credential and `me`. A failed save keeps the typed name and shows the error. The avatar lives in the top nav only (lobby and My rooms).
- **Not included:** avatars/photos, partners outside the room see the new name when they next open it.
