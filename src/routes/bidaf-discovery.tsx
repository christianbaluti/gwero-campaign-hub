import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  Archive,
  ArrowUpRight,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LoaderCircle,
  Radar,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { ConfirmAction } from "@/components/ConfirmAction";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  addBidafReviewToOpportunities,
  getBidafReviewItems,
  removeBidafReviewItem,
  setBidafReviewArchived,
  setBidafReviewKind,
  triggerBidafOpportunitySync,
} from "@/lib/bidaf.functions";
import type { BidafOpportunityKind } from "@/lib/bidaf.server";
import type { BidafReviewRow, BidafReviewStatus } from "@/lib/bidaf-review.server";

export const Route = createFileRoute("/bidaf-discovery")({
  component: BidafDiscoveryPage,
  head: () => ({
    meta: [
      { title: "BidAF discovery | Gwero OS" },
      {
        name: "description",
        content: "Review and approve external tender discoveries before adding them to Gwero OS.",
      },
    ],
  }),
});

const kinds: Array<{ value: BidafOpportunityKind; label: string; plural: string }> = [
  { value: "bid", label: "Bid", plural: "Bids" },
  { value: "eoi", label: "EOI", plural: "EOI / Prequalification" },
  { value: "rfp", label: "RFP", plural: "Requests for Proposal" },
  { value: "rfq", label: "RFQ", plural: "Requests for Quotation" },
];

const kindLabel = (kind: string) => kinds.find((item) => item.value === kind)?.label || kind;
const kindPath = (kind: string, id: string) =>
  kind === "bid"
    ? `/bids/${id}`
    : kind === "eoi"
      ? `/prequalifications/${id}`
      : kind === "rfp"
        ? `/rfps/${id}`
        : `/rfqs/${id}`;

function showBidafSyncError(error: Error) {
  if (/rejected the API token|permission to read opportunities/i.test(error.message)) {
    toast.error("BidAF connection needs attention", {
      description: "Replace the API token in Settings → Integrations, then pull again.",
      action: {
        label: "Open settings",
        onClick: () => window.location.assign("/settings?tab=integrations"),
      },
    });
    return;
  }
  toast.error(error.message);
}

function BidafDiscoveryPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<BidafReviewStatus>("pending");
  const [kind, setKind] = useState<BidafOpportunityKind | "all">("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const queryKey = ["bidaf-review", status, kind, search, page, pageSize];
  const { data, isLoading, isFetching } = useQuery({
    queryKey,
    queryFn: () => getBidafReviewItems({ data: { status, kind, search, page, pageSize } }),
  });

  const refresh = useMutation({
    mutationFn: () => triggerBidafOpportunitySync(),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["bidaf-review"] });
      if (result.status === "completed")
        toast.success(
          `BidAF review inbox refreshed: ${result.created} new, ${result.updated} updated, ${result.seen} checked.`,
        );
      else if (result.reason === "not_configured")
        toast.error("Configure the BidAF connection in Settings first.");
      else toast.info("A BidAF check is already running. Refresh again shortly.");
    },
    onError: showBidafSyncError,
  });
  const reclassify = useMutation({
    mutationFn: (input: { id: string; kind: BidafOpportunityKind }) =>
      setBidafReviewKind({ data: input }),
    onSuccess: () => {
      toast.success("Opportunity type updated.");
      void queryClient.invalidateQueries({ queryKey: ["bidaf-review"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const add = useMutation({
    mutationFn: (id: string) => addBidafReviewToOpportunities({ data: { id } }),
    onSuccess: (result) => {
      toast.success(
        result.existing ? "This opportunity was already added." : "Opportunity added to Gwero OS.",
      );
      void queryClient.invalidateQueries({ queryKey: ["bidaf-review"] });
      void queryClient.invalidateQueries({ queryKey: ["opportunities", result.kind] });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const archive = useMutation({
    mutationFn: (input: { id: string; archived: boolean }) =>
      setBidafReviewArchived({ data: input }),
    onSuccess: (_, input) => {
      toast.success(input.archived ? "Discovery item archived." : "Discovery item restored.");
      void queryClient.invalidateQueries({ queryKey: ["bidaf-review"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => removeBidafReviewItem({ data: { id } }),
    onSuccess: () => {
      toast.success("Discovery item removed. BidAF will not add it again.");
      void queryClient.invalidateQueries({ queryKey: ["bidaf-review"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const grouped = useMemo(() => {
    const groups = new Map<BidafOpportunityKind, BidafReviewRow[]>();
    for (const item of kinds) groups.set(item.value, []);
    for (const row of data?.rows || []) {
      const rowKind = row.selected_kind;
      groups.get(rowKind)?.push(row);
    }
    return [...groups.entries()].filter(([, rows]) => rows.length);
  }, [data?.rows]);
  const summary = (targetStatus: string, targetKind?: string) =>
    (data?.summary || [])
      .filter(
        (item) =>
          item.review_status === targetStatus && (!targetKind || item.selected_kind === targetKind),
      )
      .reduce((total, item) => total + Number(item.total), 0);
  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / pageSize));

  return (
    <AppShell
      title="BidAF discovery"
      description="Review external opportunities before they become live tenders in Gwero OS."
      actions={
        <Button onClick={() => refresh.mutate()} disabled={refresh.isPending}>
          {refresh.isPending ? (
            <LoaderCircle className="mr-2 size-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 size-4" />
          )}
          Pull from BidAF
        </Button>
      }
    >
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        {[
          { label: "Waiting for review", value: summary("pending"), tone: "text-amber-700" },
          { label: "Added to Gwero", value: summary("added"), tone: "text-emerald-700" },
          { label: "Archived", value: summary("archived"), tone: "text-slate-600" },
        ].map((item) => (
          <Card key={item.label}>
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-xs font-medium text-muted-foreground">{item.label}</p>
                <p className={`mt-1 text-2xl font-semibold ${item.tone}`}>{item.value}</p>
              </div>
              <span className="grid size-10 place-items-center rounded-xl bg-muted">
                <Radar className="size-5" />
              </span>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <Tabs
              value={status}
              onValueChange={(value) => {
                setStatus(value as BidafReviewStatus);
                setPage(1);
              }}
            >
              <TabsList>
                <TabsTrigger value="pending">Review</TabsTrigger>
                <TabsTrigger value="added">Added</TabsTrigger>
                <TabsTrigger value="archived">Archived</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row lg:justify-end">
              <Input
                className="sm:max-w-xs"
                placeholder="Search title, buyer or reference"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
              <Select
                value={kind}
                onValueChange={(value) => {
                  setKind(value as BidafOpportunityKind | "all");
                  setPage(1);
                }}
              >
                <SelectTrigger className="sm:w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All opportunity types</SelectItem>
                  {kinds.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.plural}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="mt-4 space-y-5">
        {isLoading ? (
          <Card>
            <CardContent className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" />
              Loading BidAF discoveries…
            </CardContent>
          </Card>
        ) : grouped.length ? (
          grouped.map(([groupKind, rows]) => (
            <section key={groupKind} className="space-y-2">
              <div className="flex items-center gap-2 px-1">
                <Badge variant="secondary">{kindLabel(groupKind)}</Badge>
                <p className="text-xs text-muted-foreground">{rows.length} on this page</p>
              </div>
              <Card>
                <CardContent className="overflow-x-auto p-0">
                  <table className="w-full min-w-[940px] text-sm">
                    <thead className="border-b bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3">Opportunity</th>
                        <th className="px-4 py-3">Buyer</th>
                        <th className="px-4 py-3">Closing</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Source status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const id = String(row["external_opportunity_id"]);
                        const selectedKind = String(row["selected_kind"]) as BidafOpportunityKind;
                        const suggestedKind = String(row["suggested_kind"]);
                        const localId = row["local_opportunity_id"]
                          ? String(row["local_opportunity_id"])
                          : "";
                        return (
                          <tr
                            key={id}
                            className="border-b last:border-0 align-top hover:bg-muted/20"
                          >
                            <td className="max-w-md px-4 py-3">
                              <p className="font-semibold text-foreground">
                                {String(row["title"])}
                              </p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {String(row["reference"] || "No reference")}
                                {row["procurement_type"]
                                  ? ` · ${String(row["procurement_type"])}`
                                  : ""}
                              </p>
                              {row["summary"] ? (
                                <p className="mt-2 line-clamp-2 text-xs leading-5 text-muted-foreground">
                                  {String(row["summary"])}
                                </p>
                              ) : null}
                              {row["source_url"] ? (
                                <a
                                  href={String(row["source_url"])}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                >
                                  Open source <ExternalLink className="size-3" />
                                </a>
                              ) : null}
                            </td>
                            <td className="px-4 py-3">
                              {String(row["buyer_name"] || "Unspecified buyer")}
                            </td>
                            <td className="px-4 py-3">
                              <span className="inline-flex items-center gap-1.5">
                                <CalendarClock className="size-4 text-muted-foreground" />
                                {row["closing_at"]
                                  ? String(row["closing_at"]).slice(0, 10)
                                  : "Not stated"}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              {status === "pending" || status === "archived" ? (
                                <div className="space-y-1">
                                  <Select
                                    value={selectedKind}
                                    onValueChange={(value) =>
                                      reclassify.mutate({ id, kind: value as BidafOpportunityKind })
                                    }
                                    disabled={reclassify.isPending}
                                  >
                                    <SelectTrigger className="h-9 w-36">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {kinds.map((item) => (
                                        <SelectItem key={item.value} value={item.value}>
                                          {item.label}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                  {selectedKind !== suggestedKind ? (
                                    <p className="text-[11px] text-amber-700">
                                      BidAF suggested {kindLabel(suggestedKind)}
                                    </p>
                                  ) : null}
                                </div>
                              ) : (
                                <Badge variant="outline">{kindLabel(selectedKind)}</Badge>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <Badge variant="secondary" className="capitalize">
                                {String(row["lifecycle"] || "Unknown")
                                  .replaceAll("_", " ")
                                  .toLowerCase()}
                              </Badge>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex justify-end gap-1">
                                {status === "pending" ? (
                                  <Button
                                    size="sm"
                                    onClick={() => add.mutate(id)}
                                    disabled={add.isPending}
                                  >
                                    <Check className="mr-1.5 size-4" />
                                    Add
                                  </Button>
                                ) : status === "added" && localId ? (
                                  <Button asChild size="sm" variant="outline">
                                    <Link to={kindPath(selectedKind, localId)}>
                                      Open <ArrowUpRight className="ml-1.5 size-4" />
                                    </Link>
                                  </Button>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => archive.mutate({ id, archived: false })}
                                    disabled={archive.isPending}
                                  >
                                    <RotateCcw className="mr-1.5 size-4" />
                                    Restore
                                  </Button>
                                )}
                                {status !== "archived" ? (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Archive discovery item"
                                    onClick={() => archive.mutate({ id, archived: true })}
                                    disabled={archive.isPending}
                                  >
                                    <Archive className="size-4" />
                                  </Button>
                                ) : null}
                                <ConfirmAction
                                  title={`Remove ${String(row["title"])} from BidAF discovery?`}
                                  description={
                                    status === "added"
                                      ? "This removes only the discovery entry. The opportunity already added to Gwero OS remains intact."
                                      : "It will be suppressed and will not return on the next BidAF pull."
                                  }
                                  confirmLabel="Remove"
                                  onConfirm={() => remove.mutateAsync(id)}
                                  disabled={remove.isPending}
                                  trigger={
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      aria-label="Remove discovery item"
                                    >
                                      <Trash2 className="size-4 text-destructive" />
                                    </Button>
                                  }
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </section>
          ))
        ) : (
          <Card>
            <CardContent className="p-8 text-center">
              <Radar className="mx-auto size-8 text-muted-foreground" />
              <p className="mt-3 font-medium">No discovery items here</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Pull from BidAF or change the filters.
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 text-sm">
        <p className="text-muted-foreground">
          {data?.total
            ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, data.total)} of ${data.total}`
            : "0 results"}
          {isFetching && !isLoading ? " · Updating…" : ""}
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            disabled={page <= 1 || isFetching}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="min-w-20 text-center">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="icon"
            disabled={page >= totalPages || isFetching}
            onClick={() => setPage((current) => current + 1)}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>
    </AppShell>
  );
}
