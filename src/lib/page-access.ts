export const pagePermissions: Readonly<Record<string, string | readonly string[]>> = {
  clients: "clients.manage",
  prospects: "prospects.view",
  campaigns: "campaigns.manage",
  inbox: "campaigns.manage",
  bids: "opportunities.manage",
  "bidaf-discovery": "opportunities.manage",
  prequalifications: "opportunities.manage",
  rfps: "opportunities.manage",
  rfqs: "opportunities.manage",
  quotations: "opportunities.manage",
  "cost-sheets": "opportunities.manage",
  vendors: "procurement.manage",
  procurement: "procurement.manage",
  projects: "operations.manage",
  jobs: "operations.manage",
  tasks: ["tasks.view", "tasks.manage", "operations.manage"],
  deals: "operations.manage",
  agreements: "operations.manage",
  marketing: "operations.manage",
  hr: ["employees.view", "employees.manage", "hr.manage"],
  recruitment: "hr.manage",
  payroll: "finance.manage",
  finance: "finance.manage",
  documents: "documents.manage",
  "secure-shares": "documents.manage",
  "document-tools": "documents.manage",
  accounts: "accounts.manage",
  meetings: "meetings.manage",
};
export function mayAccessPage(path: string, permissions: readonly string[]): boolean {
  const root = path.split("?")[0]!.split("/").filter(Boolean)[0] || "";
  if (root === "" || root === "settings") return true;
  const permission = pagePermissions[root];
  return Boolean(
    permission &&
    (typeof permission === "string"
      ? permissions.includes(permission)
      : permission.some((item) => permissions.includes(item))),
  );
}
