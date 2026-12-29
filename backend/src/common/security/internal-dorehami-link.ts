/**
 * Strict parser for Dorehami's approved internal deep-link forms.
 *
 * This function only classifies a URI. It does not authorize access, fetch a
 * preview, or imply that a profile/group/channel exists. Callers must perform
 * resource-level authorization before exposing a preview or navigating.
 */
export type InternalDorehamiLink =
  | { kind: "profile"; username: string }
  | { kind: "invite"; token: string }
  | { kind: "group"; id: string }
  | { kind: "channel"; id: string };

const INTERNAL_LINK_PATTERN =
  /^dorehami:\/\/(profile|invite|group|channel)\/([A-Za-z0-9._-]+)$/;
const USERNAME_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const OPAQUE_ID_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

export function parseInternalDorehamiLink(raw: string): InternalDorehamiLink | null {
  if (!raw || raw !== raw.trim() || /\s/.test(raw)) return null;

  const match = INTERNAL_LINK_PATTERN.exec(raw);
  if (!match || match[0] !== raw) return null;

  const [, kind, identifier] = match;
  switch (kind) {
    case "profile":
      return USERNAME_PATTERN.test(identifier)
        ? { kind: "profile", username: identifier }
        : null;
    case "invite":
      return OPAQUE_ID_PATTERN.test(identifier)
        ? { kind: "invite", token: identifier }
        : null;
    case "group":
      return OPAQUE_ID_PATTERN.test(identifier)
        ? { kind: "group", id: identifier }
        : null;
    case "channel":
      return OPAQUE_ID_PATTERN.test(identifier)
        ? { kind: "channel", id: identifier }
        : null;
    default:
      return null;
  }
}
