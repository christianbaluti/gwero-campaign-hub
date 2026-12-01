import { createServerFn } from "@tanstack/react-start";
import { authMiddleware, permissionMiddleware } from "./auth.middleware";
import { validateContract } from "./input-contract";
import type { BidafOpportunityKind } from "./bidaf.server";
import type { BidafReviewStatus } from "./bidaf-review.server";

export const syncBidafOpportunities = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async () => {
    const { runBidafOpportunitySync } = await import("./bidaf.server");
    return runBidafOpportunitySync();
  });

export const triggerBidafOpportunitySync = createServerFn({ method: "POST" })
  .middleware([permissionMiddleware("opportunities.manage")])
  .handler(async () => {
    const { runBidafOpportunitySync } = await import("./bidaf.server");
    return runBidafOpportunitySync(true);
  });

export const getBidafReviewItems = createServerFn({ method: "GET" })
  .middleware([permissionMiddleware("opportunities.manage")])
  .validator(
    (data: {
      status?: BidafReviewStatus;
      kind?: BidafOpportunityKind | "all";
      search?: string;
      page?: number;
      pageSize?: number;
    }) => validateContract(data, "getBidafReviewItems"),
  )
  .handler(async ({ data }) => {
    const { listBidafReview } = await import("./bidaf-review.server");
    return listBidafReview(data);
  });

export const setBidafReviewKind = createServerFn({ method: "POST" })
  .middleware([permissionMiddleware("opportunities.manage")])
  .validator((data: { id: string; kind: BidafOpportunityKind }) =>
    validateContract(data, "setBidafReviewKind"),
  )
  .handler(async ({ data }) => {
    const { changeBidafReviewKind } = await import("./bidaf-review.server");
    return changeBidafReviewKind(data.id, data.kind);
  });

export const addBidafReviewToOpportunities = createServerFn({ method: "POST" })
  .middleware([permissionMiddleware("opportunities.manage")])
  .validator((data: { id: string }) => validateContract(data, "addBidafReviewToOpportunities"))
  .handler(async ({ data }) => {
    const { promoteBidafReviewItem } = await import("./bidaf-review.server");
    return promoteBidafReviewItem(data.id);
  });

export const setBidafReviewArchived = createServerFn({ method: "POST" })
  .middleware([permissionMiddleware("opportunities.manage")])
  .validator((data: { id: string; archived: boolean }) =>
    validateContract(data, "setBidafReviewArchived"),
  )
  .handler(async ({ data }) => {
    const { archiveBidafReviewItem } = await import("./bidaf-review.server");
    return archiveBidafReviewItem(data.id, data.archived);
  });

export const removeBidafReviewItem = createServerFn({ method: "POST" })
  .middleware([permissionMiddleware("opportunities.manage")])
  .validator((data: { id: string }) => validateContract(data, "removeBidafReviewItem"))
  .handler(async ({ data }) => {
    const { deleteBidafReviewItem } = await import("./bidaf-review.server");
    return deleteBidafReviewItem(data.id);
  });
