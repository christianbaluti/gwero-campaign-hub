import type { Pool } from "mysql2/promise";

export type OAuthMailbox = {
  id: string;
  provider: string;
  from_email: string;
  account_kind?: string | null;
  oauth_parent_mailbox_id?: string | null;
};

export type OAuthSecret = {
  mailbox_id: string;
  smtp_password?: string | null;
  imap_password?: string | null;
  oauth_access_token?: string | null;
  oauth_refresh_token?: string | null;
  oauth_expires_at?: string | null;
};

export async function loadOAuthSecret(pool: Pool, mailbox: OAuthMailbox) {
  const secretMailboxId = mailbox.oauth_parent_mailbox_id || mailbox.id;
  const [rows] = await pool.execute("SELECT * FROM mailbox_secrets WHERE mailbox_id = ? LIMIT 1", [
    secretMailboxId,
  ]);
  return (rows as OAuthSecret[])[0];
}

export function isSharedMicrosoftMailbox(mailbox: OAuthMailbox) {
  return mailbox.provider === "outlook" && mailbox.account_kind === "shared";
}

export function microsoftMailboxPath(mailbox: OAuthMailbox, suffix: string) {
  const root = isSharedMicrosoftMailbox(mailbox)
    ? `/users/${encodeURIComponent(mailbox.from_email)}`
    : "/me";
  return `${root}${suffix}`;
}
