import test from "node:test";
import assert from "node:assert/strict";
import {
  isSharedMicrosoftMailbox,
  microsoftMailboxPath,
} from "../src/lib/microsoft-mailbox.server.ts";

test("Microsoft user mailboxes use the signed-in Graph identity", () => {
  const mailbox = {
    id: "primary",
    provider: "outlook",
    from_email: "christian@gwerosolutions.com",
    account_kind: "user",
    oauth_parent_mailbox_id: null,
  };
  assert.equal(isSharedMicrosoftMailbox(mailbox), false);
  assert.equal(microsoftMailboxPath(mailbox, "/sendMail"), "/me/sendMail");
});

test("Microsoft shared mailboxes use delegated user endpoints", () => {
  const mailbox = {
    id: "shared",
    provider: "outlook",
    from_email: "sales+team@gwerosolutions.com",
    account_kind: "shared",
    oauth_parent_mailbox_id: "primary",
  };
  assert.equal(isSharedMicrosoftMailbox(mailbox), true);
  assert.equal(
    microsoftMailboxPath(mailbox, "/mailFolders/inbox/messages"),
    "/users/sales%2Bteam%40gwerosolutions.com/mailFolders/inbox/messages",
  );
});
