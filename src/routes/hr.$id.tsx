import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  BriefcaseBusiness,
  FileText,
  KeyRound,
  Mail,
  Pencil,
  Send,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, money } from "@/components/AppShell";
import { QueryState } from "@/components/QueryState";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getEmployeeWorkspace, inviteEmployeeUser, saveEmployee } from "@/lib/employees.functions";

export const Route = createFileRoute("/hr/$id")({ component: EmployeePage });
function EmployeePage() {
  const { id } = Route.useParams();
  const query = useQuery({
    queryKey: ["employee-workspace", id],
    queryFn: () => getEmployeeWorkspace({ data: { id } }),
  });
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [roleId, setRoleId] = useState("");
  const [edit, setEdit] = useState({
    fullName: "",
    employeeNumber: "",
    email: "",
    phone: "",
    jobTitle: "",
    department: "",
    employmentType: "full-time",
    status: "active",
    startDate: "",
    managerEmployeeId: "",
  });
  const invite = useMutation({
    mutationFn: () => inviteEmployeeUser({ data: { employeeId: id, roleId } }),
    onSuccess: (result) => {
      toast.success(
        result.alreadyActive ? "Existing active account linked" : "Invitation email sent",
      );
      setInviteOpen(false);
      void query.refetch();
    },
    onError: (e) => toast.error(e.message),
  });
  const editor = useMutation({
    mutationFn: () =>
      saveEmployee({
        data: {
          id,
          ...edit,
          startDate: edit.startDate || null,
          managerEmployeeId: edit.managerEmployeeId || null,
        },
      }),
    onSuccess: () => {
      toast.success("Employee updated");
      setEditOpen(false);
      void query.refetch();
    },
    onError: (error) => toast.error(error.message),
  });
  const employee = query.data?.employee as Record<string, unknown> | undefined;
  const roles = (query.data?.roles || []) as Array<{ id: string; name: string }>;
  return (
    <AppShell
      title={String(employee?.["full_name"] || "Employee")}
      description={
        [employee?.["job_title"], employee?.["department"]].filter(Boolean).join(" · ") ||
        "Employee workspace"
      }
      actions={
        <>
          <Button variant="outline" asChild>
            <Link to="/hr">
              <ArrowLeft className="mr-2 size-4" />
              People
            </Link>
          </Button>
          {query.data?.canManage && employee ? (
            <Button
              variant="outline"
              onClick={() => {
                setEdit({
                  fullName: String(employee["full_name"] || ""),
                  employeeNumber: String(employee["employee_number"] || ""),
                  email: String(employee["email"] || ""),
                  phone: String(employee["phone"] || ""),
                  jobTitle: String(employee["job_title"] || ""),
                  department: String(employee["department"] || ""),
                  employmentType: String(employee["employment_type"] || "full-time"),
                  status: String(employee["status"] || "active"),
                  startDate: String(employee["start_date"] || "").slice(0, 10),
                  managerEmployeeId: String(employee["manager_employee_id"] || ""),
                });
                setEditOpen(true);
              }}
            >
              <Pencil className="mr-2 size-4" />
              Edit employee
            </Button>
          ) : null}
          {query.data?.canInvite && employee?.["user_status"] !== "active" ? (
            <Button onClick={() => setInviteOpen(true)}>
              <Send className="mr-2 size-4" />
              {employee?.["user_status"] === "invited" ? "Resend invitation" : "Invite to OS"}
            </Button>
          ) : null}
        </>
      }
    >
      <QueryState error={query.error} retry={() => void query.refetch()} />
      {employee ? (
        <>
          <section className="mb-5 grid gap-4 rounded-2xl border bg-card p-5 md:grid-cols-4">
            <Fact label="Employee number" value={employee["employee_number"]} />
            <Fact label="Email" value={employee["email"]} />
            <Fact label="Employment" value={employee["employment_type"]} />
            <Fact label="OS role" value={employee["role_name"] || "Not invited"} />
          </section>
          {query.data?.canInspect ? (
            <Tabs defaultValue="tasks" className="space-y-4">
              <div className="overflow-x-auto rounded-xl border bg-card p-1.5">
                <TabsList className="h-auto min-w-max justify-start bg-muted/70 p-1">
                  <TabsTrigger value="tasks">Tasks &amp; activity</TabsTrigger>
                  <TabsTrigger value="tenders">Bids &amp; tenders</TabsTrigger>
                  <TabsTrigger value="documents">Documents</TabsTrigger>
                  {query.data?.sensitive ? (
                    <>
                      <TabsTrigger value="payroll">Payroll &amp; payslips</TabsTrigger>
                      <TabsTrigger value="access">Account access</TabsTrigger>
                    </>
                  ) : null}
                </TabsList>
              </div>

              <TabsContent value="tasks" className="mt-0">
                <Panel
                  icon={BriefcaseBusiness}
                  title="Tasks and activities"
                  empty="No assigned tasks."
                >
                  {(query.data?.tasks as Array<Record<string, unknown>>).map((item) => (
                    <Row
                      key={String(item["id"])}
                      title={String(item["title"])}
                      detail={`${String(item["status"]).replaceAll("_", " ")} · ${item["due_date"] ? `due ${new Date(String(item["due_date"])).toLocaleDateString()}` : "no due date"}`}
                    />
                  ))}
                </Panel>
              </TabsContent>

              <TabsContent value="tenders" className="mt-0">
                <Panel icon={ShieldCheck} title="Bids and tenders" empty="No assigned tender work.">
                  {(query.data?.tenders as Array<Record<string, unknown>>).map((item) => (
                    <Row
                      key={`${item["opportunity_type"]}-${item["opportunity_id"]}-${item["work_item"]}`}
                      title={String(item["opportunity_title"] || item["opportunity_type"])}
                      detail={`${String(item["work_item"])} · ${String(item["status"])}`}
                    />
                  ))}
                </Panel>
              </TabsContent>

              <TabsContent value="documents" className="mt-0">
                <Panel
                  icon={FileText}
                  title="Document access"
                  empty="No documents have been shared with this person."
                >
                  {(query.data?.documents as Array<Record<string, unknown>>).map((item) => (
                    <Row
                      key={String(item["id"])}
                      title={String(item["title"])}
                      detail={`${String(item["access_level"])} access`}
                    />
                  ))}
                </Panel>
              </TabsContent>

              {query.data?.sensitive ? (
                <>
                  <TabsContent value="payroll" className="mt-0">
                    <Panel
                      icon={Wallet}
                      title="Payroll and payslips"
                      empty="No payroll items recorded."
                    >
                      {(query.data?.payroll as Array<Record<string, unknown>>).map((item) => (
                        <Row
                          key={String(item["id"])}
                          title={String(item["period"])}
                          detail={`${money(Number(item["net"]), String(item["currency"]))} net · ${String(item["status"])}`}
                        />
                      ))}
                    </Panel>
                  </TabsContent>

                  <TabsContent value="access" className="mt-0 grid gap-4 xl:grid-cols-2">
                    <Panel icon={Mail} title="Email accounts" empty="No sending accounts shared.">
                      {(query.data?.mailboxes as Array<Record<string, unknown>>).map((item) => (
                        <Row
                          key={String(item["id"])}
                          title={String(item["from_email"])}
                          detail={`${String(item["provider"])} · ${item["can_manage"] ? "can manage" : "send only"}`}
                        />
                      ))}
                    </Panel>
                    <Panel
                      icon={KeyRound}
                      title="Portal account access"
                      empty="No portal accounts associated with this person."
                    >
                      {(query.data?.accounts as Array<Record<string, unknown>>).map((item) => (
                        <Row
                          key={String(item["id"])}
                          title={String(item["portal_name"])}
                          detail={`${String(item["category"])} · ${String(item["status"])}`}
                        />
                      ))}
                    </Panel>
                  </TabsContent>
                </>
              ) : null}
            </Tabs>
          ) : (
            <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
              Your role can view the employee directory, but not another employee&apos;s work or
              access records.
            </div>
          )}
        </>
      ) : null}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite {String(employee?.["full_name"] || "employee")}</DialogTitle>
            <DialogDescription>
              An email will contain a single-use 72-hour link to set their own password. Select the
              role that controls what they can see.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label>Role and permissions</Label>
            <Select value={roleId} onValueChange={setRoleId}>
              <SelectTrigger className="mt-2">
                <SelectValue placeholder="Choose role" />
              </SelectTrigger>
              <SelectContent>
                {roles.map((role) => (
                  <SelectItem key={role.id} value={role.id}>
                    {role.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button disabled={!roleId || invite.isPending} onClick={() => invite.mutate()}>
            {invite.isPending ? "Sending securely…" : "Send invitation"}
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit employee</DialogTitle>
            <DialogDescription>Update the employment record and contact details.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <EditField
              label="Full name"
              value={edit.fullName}
              onChange={(value) => setEdit({ ...edit, fullName: value })}
            />
            <EditField
              label="Employee number"
              value={edit.employeeNumber}
              onChange={(value) => setEdit({ ...edit, employeeNumber: value })}
            />
            <EditField
              label="Email"
              value={edit.email}
              type="email"
              onChange={(value) => setEdit({ ...edit, email: value })}
            />
            <EditField
              label="Phone"
              value={edit.phone}
              onChange={(value) => setEdit({ ...edit, phone: value })}
            />
            <EditField
              label="Job title"
              value={edit.jobTitle}
              onChange={(value) => setEdit({ ...edit, jobTitle: value })}
            />
            <EditField
              label="Department"
              value={edit.department}
              onChange={(value) => setEdit({ ...edit, department: value })}
            />
            <div>
              <Label>Employment type</Label>
              <Select
                value={edit.employmentType}
                onValueChange={(value) => setEdit({ ...edit, employmentType: value })}
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["full-time", "part-time", "contract", "internship"].map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Status</Label>
              <Select
                value={edit.status}
                onValueChange={(value) => setEdit({ ...edit, status: value })}
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["active", "probation", "leave", "exited"].map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <EditField
              label="Start date"
              value={edit.startDate}
              type="date"
              onChange={(value) => setEdit({ ...edit, startDate: value })}
            />
          </div>
          <Button disabled={!edit.fullName || editor.isPending} onClick={() => editor.mutate()}>
            {editor.isPending ? "Saving…" : "Save employee"}
          </Button>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
function Fact({ label, value }: { label: string; value: unknown }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 break-words font-medium text-[#17243d]">{String(value || "Not set")}</p>
    </div>
  );
}
function EditField({
  label,
  value,
  type = "text",
  onChange,
}: {
  label: string;
  value: string;
  type?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <Label>{label}</Label>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1.5 flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
      />
    </div>
  );
}
function Panel({
  icon: Icon,
  title,
  empty,
  children,
}: {
  icon: typeof BriefcaseBusiness;
  title: string;
  empty: string;
  children: React.ReactNode;
}) {
  const has = Array.isArray(children) ? children.length > 0 : Boolean(children);
  return (
    <section className="rounded-2xl border bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <span className="grid size-9 place-items-center rounded-xl bg-[#e8f7f9] text-[#127f96]">
          <Icon className="size-4" />
        </span>
        <h2 className="font-semibold text-[#17243d]">{title}</h2>
      </div>
      <div className="divide-y">
        {has ? children : <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>}
      </div>
    </section>
  );
}
function Row({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="py-3">
      <p className="text-sm font-semibold text-[#17243d]">{title}</p>
      <p className="mt-0.5 text-xs capitalize text-muted-foreground">{detail}</p>
    </div>
  );
}
