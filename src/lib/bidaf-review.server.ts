import { randomUUID } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import {
  bidafSourceNotes,
  mapBidafOpportunityKind,
  type BidafOpportunity,
  type BidafOpportunityKind,
} from "./bidaf.server";
import { getPool } from "./db.server";
import { findOrganizationMatch } from "./organization-matching";

export type BidafReviewStatus = "pending" | "added" | "archived";

export type BidafReviewRow = {
  external_opportunity_id: string;
  suggested_kind: BidafOpportunityKind;
  selected_kind: BidafOpportunityKind;
  review_status: BidafReviewStatus;
  title: string;
  reference: string | null;
  buyer_name: string | null;
  procurement_type: string | null;
  lifecycle: string | null;
  published_at: string | null;
  closing_at: string | null;
  estimated_amount: number;
  currency: string;
  source_url: string | null;
  summary: string | null;
  regions: string | null;
  sectors: string | null;
  local_kind: BidafOpportunityKind | null;
  local_opportunity_id: string | null;
  first_seen_at: string | null;
  last_seen_at: string | null;
  last_synced_at: string;
  added_at: string | null;
  archived_at: string | null;
};

function clean(value: string | null | undefined, limit: number) {
  return value?.trim().slice(0, limit) || null;
}

function safeExternalUrl(value?: string | null) {
  const candidate = clean(value, 1000);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function databaseDate(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 23).replace("T", " ");
}

function amount(value?: string | null) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function dateOnly(value?: string | Date | null) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

function assertKind(value: string): asserts value is BidafOpportunityKind {
  if (!(["bid", "eoi", "rfp", "rfq"] as string[]).includes(value))
    throw new Error("Choose a valid opportunity type.");
}

export async function stageBidafOpportunity(connection: PoolConnection, item: BidafOpportunity) {
  const [existingRows] = await connection.query<
    Array<RowDataPacket & { external_version: string | null }>
  >(
    "SELECT external_version FROM bidaf_review_opportunities WHERE external_opportunity_id = ? LIMIT 1",
    [item.id],
  );
  const [linkRows] = await connection.query<
    Array<
      RowDataPacket & {
        local_kind: BidafOpportunityKind;
        local_opportunity_id: string;
        is_suppressed: number;
      }
    >
  >(
    `SELECT local_kind, local_opportunity_id, is_suppressed
       FROM bidaf_opportunity_links WHERE external_opportunity_id = ? LIMIT 1`,
    [item.id],
  );
  const existing = existingRows[0];
  const link = linkRows[0];
  const suggestedKind = mapBidafOpportunityKind(item.procurement_type);
  const initialStatus = link ? (link.is_suppressed ? "deleted" : "added") : "pending";
  const title = clean(item.title, 255) || `BidAF opportunity ${item.id}`;
  const closingAt = databaseDate(item.closing_at || item.closing_date);
  const sourceUrl = safeExternalUrl(item.original_source_url);

  await connection.execute(
    `INSERT INTO bidaf_review_opportunities
      (external_opportunity_id, suggested_kind, selected_kind, review_status, title, reference,
       buyer_external_id, buyer_name, procurement_type, lifecycle, published_at, closing_at,
       estimated_amount, currency, source_url, summary, regions, sectors, external_version,
       source_payload, local_kind, local_opportunity_id, first_seen_at, last_seen_at, last_synced_at,
       added_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3),
       IF(?, NOW(3), NULL))
     ON DUPLICATE KEY UPDATE
       suggested_kind = VALUES(suggested_kind), title = VALUES(title), reference = VALUES(reference),
       buyer_external_id = VALUES(buyer_external_id), buyer_name = VALUES(buyer_name),
       procurement_type = VALUES(procurement_type), lifecycle = VALUES(lifecycle),
       published_at = VALUES(published_at), closing_at = VALUES(closing_at),
       estimated_amount = VALUES(estimated_amount), currency = VALUES(currency),
       source_url = VALUES(source_url), summary = VALUES(summary), regions = VALUES(regions),
       sectors = VALUES(sectors), external_version = VALUES(external_version),
       source_payload = VALUES(source_payload), first_seen_at = VALUES(first_seen_at),
       last_seen_at = VALUES(last_seen_at), last_synced_at = NOW(3),
       local_kind = COALESCE(local_kind, VALUES(local_kind)),
       local_opportunity_id = COALESCE(local_opportunity_id, VALUES(local_opportunity_id)),
       review_status = CASE
         WHEN review_status = 'deleted' THEN 'deleted'
         WHEN VALUES(review_status) = 'added' THEN 'added'
         ELSE review_status
       END,
       added_at = CASE
         WHEN added_at IS NULL AND VALUES(review_status) = 'added' THEN NOW(3)
         ELSE added_at
       END`,
    [
      item.id,
      suggestedKind,
      link?.local_kind || suggestedKind,
      initialStatus,
      title,
      clean(item.reference, 80),
      clean(item.buyer?.id, 120),
      clean(item.buyer?.name, 255),
      clean(item.procurement_type, 255),
      clean(item.lifecycle, 40),
      databaseDate(item.published_at),
      closingAt,
      amount(item.estimated_amount),
      clean(item.currency, 10) || "MWK",
      sourceUrl,
      item.summary?.trim() || null,
      JSON.stringify(item.regions || []),
      JSON.stringify(item.sectors || []),
      clean(item.version, 128),
      JSON.stringify(item),
      link?.local_kind || null,
      link?.local_opportunity_id || null,
      databaseDate(item.first_seen_at),
      databaseDate(item.last_seen_at),
      initialStatus === "added",
    ],
  );
  if (!existing) return "created" as const;
  return existing.external_version === item.version ? ("unchanged" as const) : ("updated" as const);
}

export async function listBidafReview(input: {
  status?: BidafReviewStatus;
  kind?: BidafOpportunityKind | "all";
  search?: string;
  page?: number;
  pageSize?: number;
}) {
  const status = input.status || "pending";
  const kind = input.kind || "all";
  const search = (input.search || "").trim().slice(0, 120);
  const pageSize = Math.max(10, Math.min(50, Number(input.pageSize || 20)));
  const page = Math.max(1, Number(input.page || 1));
  const where = ["review_status = ?"];
  const parameters: Array<string | number> = [status];
  if (kind !== "all") {
    assertKind(kind);
    where.push("selected_kind = ?");
    parameters.push(kind);
  }
  if (search) {
    where.push(
      "LOWER(CONCAT_WS(' ', title, reference, buyer_name, procurement_type, summary)) LIKE ?",
    );
    parameters.push(`%${search.toLowerCase()}%`);
  }
  const pool = getPool();
  const [countRows] = await pool.execute<Array<RowDataPacket & { total: number }>>(
    `SELECT COUNT(*) AS total FROM bidaf_review_opportunities WHERE ${where.join(" AND ")}`,
    parameters,
  );
  const total = Number((countRows as Array<RowDataPacket & { total: number }>)[0]?.total || 0);
  const [rows] = await pool.execute<Array<RowDataPacket & BidafReviewRow>>(
    `SELECT external_opportunity_id, suggested_kind, selected_kind, review_status, title, reference,
            buyer_name, procurement_type, lifecycle, published_at, closing_at, estimated_amount,
            currency, source_url, summary, regions, sectors, local_kind, local_opportunity_id,
            first_seen_at, last_seen_at, last_synced_at, added_at, archived_at
       FROM bidaf_review_opportunities
      WHERE ${where.join(" AND ")}
      ORDER BY CASE WHEN closing_at IS NULL THEN 1 ELSE 0 END, closing_at, updated_at DESC
      LIMIT ? OFFSET ?`,
    [...parameters, pageSize, (page - 1) * pageSize],
  );
  const [summaryRows] = await pool.execute<
    Array<
      RowDataPacket & {
        review_status: BidafReviewStatus;
        selected_kind: BidafOpportunityKind;
        total: number;
      }
    >
  >(
    `SELECT review_status, selected_kind, COUNT(*) AS total
       FROM bidaf_review_opportunities WHERE review_status <> 'deleted'
      GROUP BY review_status, selected_kind`,
  );
  return JSON.parse(JSON.stringify({ rows, total, page, pageSize, summary: summaryRows })) as {
    rows: BidafReviewRow[];
    total: number;
    page: number;
    pageSize: number;
    summary: Array<{ review_status: string; selected_kind: string; total: number }>;
  };
}

export async function changeBidafReviewKind(id: string, kind: string) {
  assertKind(kind);
  const [result] = await getPool().execute(
    `UPDATE bidaf_review_opportunities SET selected_kind = ?
      WHERE external_opportunity_id = ? AND review_status IN ('pending', 'archived')`,
    [kind, id],
  );
  if (!(result as { affectedRows: number }).affectedRows)
    throw new Error("This discovery item can no longer be reclassified.");
  return { ok: true };
}

export async function archiveBidafReviewItem(id: string, archived: boolean) {
  const [result] = await getPool().execute(
    archived
      ? `UPDATE bidaf_review_opportunities SET review_status = 'archived', archived_at = NOW(3)
          WHERE external_opportunity_id = ? AND review_status IN ('pending', 'added')`
      : `UPDATE bidaf_review_opportunities
            SET review_status = IF(local_opportunity_id IS NULL, 'pending', 'added'), archived_at = NULL
          WHERE external_opportunity_id = ? AND review_status = 'archived'`,
    [id],
  );
  if (!(result as { affectedRows: number }).affectedRows)
    throw new Error("This discovery item could not be updated.");
  return { ok: true };
}

export async function deleteBidafReviewItem(id: string) {
  const [result] = await getPool().execute(
    `UPDATE bidaf_review_opportunities
        SET review_status = 'deleted', archived_at = NULL
      WHERE external_opportunity_id = ? AND review_status <> 'deleted'`,
    [id],
  );
  if (!(result as { affectedRows: number }).affectedRows)
    throw new Error("This discovery item was already removed.");
  return { ok: true };
}

async function clientForReview(
  connection: PoolConnection,
  row: RowDataPacket & { buyer_external_id: string | null; buyer_name: string | null },
) {
  if (!row.buyer_name) return null;
  if (row.buyer_external_id) {
    const [linked] = await connection.query<Array<RowDataPacket & { client_id: string }>>(
      "SELECT client_id FROM bidaf_buyer_links WHERE external_buyer_id = ? LIMIT 1",
      [row.buyer_external_id],
    );
    if (linked[0]) return linked[0].client_id;
  }
  const [clients] = await connection.query<
    Array<RowDataPacket & { id: string; name: string; company: string | null }>
  >(
    `SELECT id, name, company FROM clients
      ORDER BY created_at`,
  );
  const existing = findOrganizationMatch(row.buyer_name, clients);
  const clientId = existing?.id || randomUUID();
  if (!existing) {
    await connection.execute(
      `INSERT INTO clients (id, name, company, status, notes)
       VALUES (?, ?, ?, 'active', 'Created when a reviewed BidAF opportunity was accepted.')`,
      [clientId, row.buyer_name, row.buyer_name],
    );
  }
  if (row.buyer_external_id) {
    await connection.execute(
      `INSERT INTO bidaf_buyer_links (external_buyer_id, client_id, buyer_name)
       VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE client_id = VALUES(client_id), buyer_name = VALUES(buyer_name)`,
      [row.buyer_external_id, clientId, row.buyer_name],
    );
  }
  return clientId;
}

export async function promoteBidafReviewItem(id: string) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query<
      Array<
        RowDataPacket & {
          external_opportunity_id: string;
          selected_kind: BidafOpportunityKind;
          review_status: string;
          title: string;
          reference: string | null;
          buyer_external_id: string | null;
          buyer_name: string | null;
          published_at: Date | string | null;
          closing_at: Date | string | null;
          estimated_amount: number;
          currency: string;
          source_url: string | null;
          source_payload: string;
          external_version: string | null;
          lifecycle: string | null;
          first_seen_at: Date | string | null;
          last_seen_at: Date | string | null;
          local_opportunity_id: string | null;
        }
      >
    >(
      "SELECT * FROM bidaf_review_opportunities WHERE external_opportunity_id = ? LIMIT 1 FOR UPDATE",
      [id],
    );
    const row = rows[0];
    if (!row) throw new Error("BidAF discovery item not found.");
    if (row.review_status === "added" && row.local_opportunity_id) {
      await connection.commit();
      return { ok: true, kind: row.selected_kind, id: row.local_opportunity_id, existing: true };
    }
    if (row.review_status !== "pending")
      throw new Error("Restore this discovery item before adding it to opportunities.");
    assertKind(row.selected_kind);
    const opportunityId = randomUUID();
    const clientId = await clientForReview(connection, row);
    const buyer = row.buyer_name || "Unspecified buyer";
    const dueDate = dateOnly(row.closing_at);
    const publishedDate = dateOnly(row.published_at);
    let source: BidafOpportunity;
    try {
      source = JSON.parse(row.source_payload) as BidafOpportunity;
    } catch {
      source = {
        id: row.external_opportunity_id,
        title: row.title,
        reference: row.reference,
        buyer: row.buyer_name ? { id: row.buyer_external_id || "", name: row.buyer_name } : null,
        procurement_type: null,
        lifecycle: row.lifecycle,
        published_at: publishedDate,
        closing_at: dueDate,
        closing_date: dueDate,
        estimated_amount: String(row.estimated_amount || 0),
        currency: row.currency,
        original_source_url: row.source_url,
        first_seen_at: row.first_seen_at ? String(row.first_seen_at) : null,
        last_seen_at: row.last_seen_at ? String(row.last_seen_at) : null,
        version: row.external_version,
      };
    }
    const notes = bidafSourceNotes(source).replace(
      "Imported automatically from BidAF.",
      "Reviewed and added from BidAF discovery.",
    );
    if (row.selected_kind === "bid") {
      await connection.execute(
        `INSERT INTO bids
          (id, reference, title, buyer, client_id, status, closing_date, value, currency, notes,
           submission_type, portal_url)
         VALUES (?, ?, ?, ?, ?, 'identified', ?, ?, ?, ?, 'portal', ?)`,
        [
          opportunityId,
          row.reference,
          row.title,
          buyer,
          clientId,
          dueDate,
          row.estimated_amount,
          row.currency,
          notes,
          row.source_url,
        ],
      );
    } else if (row.selected_kind === "eoi") {
      await connection.execute(
        `INSERT INTO prequalifications
          (id, reference, title, buyer, client_id, status, due_date, valid_until, value, currency,
           notes, response_channel, portal_url, submission_type)
         VALUES (?, ?, ?, ?, ?, 'preparing', ?, ?, ?, ?, ?, 'portal', ?, 'eoi')`,
        [
          opportunityId,
          row.reference,
          row.title,
          buyer,
          clientId,
          dueDate,
          dueDate,
          row.estimated_amount,
          row.currency,
          notes,
          row.source_url,
        ],
      );
    } else {
      await connection.execute(
        `INSERT INTO requests
          (id, reference, title, issuer, client_id, request_type, status, received_date, due_date,
           value, currency, notes, submission_type, portal_url)
         VALUES (?, ?, ?, ?, ?, ?, 'received', ?, ?, ?, ?, ?, 'portal', ?)`,
        [
          opportunityId,
          row.reference,
          row.title,
          buyer,
          clientId,
          row.selected_kind,
          publishedDate,
          dueDate,
          row.estimated_amount,
          row.currency,
          notes,
          row.source_url,
        ],
      );
    }
    await connection.execute(
      `INSERT INTO bidaf_opportunity_links
        (external_opportunity_id, local_kind, local_opportunity_id, external_version, lifecycle,
         source_url, source_payload, first_seen_at, last_seen_at, last_synced_at, is_suppressed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), FALSE)
       ON DUPLICATE KEY UPDATE local_kind = VALUES(local_kind),
         local_opportunity_id = VALUES(local_opportunity_id), external_version = VALUES(external_version),
         lifecycle = VALUES(lifecycle), source_url = VALUES(source_url),
         source_payload = VALUES(source_payload), first_seen_at = VALUES(first_seen_at),
         last_seen_at = VALUES(last_seen_at), last_synced_at = NOW(3), is_suppressed = FALSE`,
      [
        row.external_opportunity_id,
        row.selected_kind,
        opportunityId,
        row.external_version,
        row.lifecycle,
        row.source_url,
        row.source_payload,
        row.first_seen_at,
        row.last_seen_at,
      ],
    );
    await connection.execute(
      `UPDATE bidaf_review_opportunities
          SET review_status = 'added', local_kind = ?, local_opportunity_id = ?, added_at = NOW(3),
              archived_at = NULL
        WHERE external_opportunity_id = ?`,
      [row.selected_kind, opportunityId, row.external_opportunity_id],
    );
    await connection.commit();
    return { ok: true, kind: row.selected_kind, id: opportunityId, existing: false };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
