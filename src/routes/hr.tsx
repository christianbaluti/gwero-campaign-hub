import { useState } from "react";
import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Mail, Network, Plus, Search, UserRound, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { QueryState } from "@/components/QueryState";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  deleteOrganizationPosition,
  getEmployeeDirectory,
  saveEmployee,
  saveOrganizationPosition,
} from "@/lib/employees.functions";

export const Route = createFileRoute("/hr")({ component: HrRoute });
type Employee = {
  id: string;
  full_name: string;
  employee_number: string | null;
  email: string | null;
  phone: string | null;
  job_title: string | null;
  department: string | null;
  employment_type: string;
  status: string;
  start_date: string | null;
  user_id: string | null;
  user_status: string | null;
  role_name: string | null;
};
type Position = {
  id: string;
  title: string;
  department: string | null;
  parent_id: string | null;
  employee_id: string | null;
  position_order: number;
  full_name: string | null;
  email: string | null;
  employee_status: string | null;
};
const employeeDraft = {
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
};
const positionDraft = { title: "", department: "", parentId: "", employeeId: "", order: 0 };

function HrRoute() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const normalizedPath = pathname.replace(/\/+$/, "") || "/";

  return normalizedPath === "/hr" ? <HrPage /> : <Outlet />;
}

function HrPage() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["employee-directory"],
    queryFn: () => getEmployeeDirectory(),
  });
  const [view, setView] = useState<"directory" | "organogram">("directory");
  const [search, setSearch] = useState("");
  const [employeeOpen, setEmployeeOpen] = useState(false);
  const [positionOpen, setPositionOpen] = useState(false);
  const [positionId, setPositionId] = useState<string | null>(null);
  const [employee, setEmployee] = useState(employeeDraft);
  const [position, setPosition] = useState(positionDraft);
  const employees = (query.data?.employees || []) as Employee[];
  const positions = (query.data?.positions || []) as Position[];
  const refresh = () => qc.invalidateQueries({ queryKey: ["employee-directory"] });
  const employeeSave = useMutation({
    mutationFn: () =>
      saveEmployee({
        data: {
          ...employee,
          startDate: employee.startDate || null,
          managerEmployeeId: employee.managerEmployeeId || null,
        },
      }),
    onSuccess: () => {
      toast.success("Employee added");
      setEmployeeOpen(false);
      setEmployee(employeeDraft);
      void refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const positionSave = useMutation({
    mutationFn: () =>
      saveOrganizationPosition({
        data: {
          ...position,
          ...(positionId ? { id: positionId } : {}),
          parentId: position.parentId || null,
          employeeId: position.employeeId || null,
        },
      }),
    onSuccess: () => {
      toast.success(positionId ? "Position updated" : "Position added to the organogram");
      setPositionOpen(false);
      setPositionId(null);
      setPosition(positionDraft);
      void refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const filtered = employees.filter((item) =>
    [item.full_name, item.email, item.job_title, item.department].some((value) =>
      value?.toLowerCase().includes(search.toLowerCase()),
    ),
  );
  return (
    <AppShell
      title="People & organisation"
      description="A permission-aware employee directory, visual reporting structure and secure people workspace."
      actions={
        query.data?.canManage ? (
          <>
            <Button variant="outline" onClick={() => setPositionOpen(true)}>
              <Network className="mr-2 size-4" />
              Add position
            </Button>
            <Button onClick={() => setEmployeeOpen(true)}>
              <Plus className="mr-2 size-4" />
              Add employee
            </Button>
          </>
        ) : null
      }
    >
      <QueryState error={query.error} retry={() => void query.refetch()} />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-3">
        <div className="flex rounded-xl bg-accent p-1">
          <button
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${view === "directory" ? "bg-white shadow-sm" : "text-muted-foreground"}`}
            onClick={() => setView("directory")}
          >
            <UsersRound className="mr-2 inline size-4" />
            Directory
          </button>
          <button
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${view === "organogram" ? "bg-white shadow-sm" : "text-muted-foreground"}`}
            onClick={() => setView("organogram")}
          >
            <Network className="mr-2 inline size-4" />
            Organogram
          </button>
        </div>
        {view === "directory" ? (
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find an employee"
              className="pl-9"
            />
          </div>
        ) : null}
      </div>
      {view === "directory" ? (
        <div className="overflow-hidden rounded-2xl border bg-card">
          <div className="hidden grid-cols-[1.4fr_1fr_1fr_.7fr] gap-4 border-b px-5 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground md:grid">
            <span>Employee</span>
            <span>Position</span>
            <span>OS access</span>
            <span>Status</span>
          </div>
          {filtered.map((item) => (
            <Link
              key={item.id}
              to="/hr/$id"
              params={{ id: item.id }}
              className="grid gap-3 border-b px-5 py-4 transition last:border-0 hover:bg-accent/40 md:grid-cols-[1.4fr_1fr_1fr_.7fr] md:items-center"
            >
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#e8f7f9] font-bold text-[#127f96]">
                  {item.full_name
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((p) => p[0])
                    .join("")}
                </span>
                <span>
                  <span className="block font-semibold text-[#17243d]">{item.full_name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {item.email || item.employee_number || "No contact email"}
                  </span>
                </span>
              </div>
              <div>
                <p className="text-sm font-medium">{item.job_title || "Position not assigned"}</p>
                <p className="text-xs text-muted-foreground">
                  {item.department || "No department"}
                </p>
              </div>
              <div>
                <p className="text-sm">{item.role_name || "No OS role"}</p>
                <p className="text-xs text-muted-foreground">
                  {item.user_status ? `Account ${item.user_status}` : "Not invited"}
                </p>
              </div>
              <span className="w-fit rounded-full bg-accent px-2.5 py-1 text-xs capitalize">
                {item.status}
              </span>
            </Link>
          ))}
          {!filtered.length ? (
            <p className="p-10 text-center text-sm text-muted-foreground">
              No employees match this search.
            </p>
          ) : null}
        </div>
      ) : (
        <Organogram
          positions={positions}
          canManage={Boolean(query.data?.canManage)}
          onEdit={(item) => {
            setPositionId(item.id);
            setPosition({
              title: item.title,
              department: item.department || "",
              parentId: item.parent_id || "",
              employeeId: item.employee_id || "",
              order: item.position_order,
            });
            setPositionOpen(true);
          }}
        />
      )}
      <Dialog open={employeeOpen} onOpenChange={setEmployeeOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add employee</DialogTitle>
            <DialogDescription>
              Create the employment record first. You can invite the person to Gwero OS from their
              profile.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name">
              <Input
                value={employee.fullName}
                onChange={(e) => setEmployee({ ...employee, fullName: e.target.value })}
              />
            </Field>
            <Field label="Employee number">
              <Input
                value={employee.employeeNumber}
                onChange={(e) => setEmployee({ ...employee, employeeNumber: e.target.value })}
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                value={employee.email}
                onChange={(e) => setEmployee({ ...employee, email: e.target.value })}
              />
            </Field>
            <Field label="Phone">
              <Input
                value={employee.phone}
                onChange={(e) => setEmployee({ ...employee, phone: e.target.value })}
              />
            </Field>
            <Field label="Job title">
              <Input
                value={employee.jobTitle}
                onChange={(e) => setEmployee({ ...employee, jobTitle: e.target.value })}
              />
            </Field>
            <Field label="Department">
              <Input
                value={employee.department}
                onChange={(e) => setEmployee({ ...employee, department: e.target.value })}
              />
            </Field>
            <Field label="Employment type">
              <Select
                value={employee.employmentType}
                onValueChange={(value) => setEmployee({ ...employee, employmentType: value })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["full-time", "part-time", "contract", "internship"].map((v) => (
                    <SelectItem key={v} value={v}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Start date">
              <Input
                type="date"
                value={employee.startDate}
                onChange={(e) => setEmployee({ ...employee, startDate: e.target.value })}
              />
            </Field>
          </div>
          <Button
            disabled={!employee.fullName || employeeSave.isPending}
            onClick={() => employeeSave.mutate()}
          >
            {employeeSave.isPending ? "Saving…" : "Add employee"}
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog
        open={positionOpen}
        onOpenChange={(open) => {
          setPositionOpen(open);
          if (!open) {
            setPositionId(null);
            setPosition(positionDraft);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {positionId ? "Edit organogram position" : "Add organogram position"}
            </DialogTitle>
            <DialogDescription>
              Place a role under its reporting position and optionally seat an employee.
            </DialogDescription>
          </DialogHeader>
          <Field label="Position title">
            <Input
              value={position.title}
              onChange={(e) => setPosition({ ...position, title: e.target.value })}
            />
          </Field>
          <Field label="Department">
            <Input
              value={position.department}
              onChange={(e) => setPosition({ ...position, department: e.target.value })}
            />
          </Field>
          <Field label="Reports to">
            <Select
              value={position.parentId || "none"}
              onValueChange={(value) =>
                setPosition({ ...position, parentId: value === "none" ? "" : value })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Top-level position</SelectItem>
                {positions
                  .filter((p) => p.id !== positionId)
                  .map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.title}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Employee">
            <Select
              value={position.employeeId || "vacant"}
              onValueChange={(value) =>
                setPosition({ ...position, employeeId: value === "vacant" ? "" : value })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="vacant">Vacant</SelectItem>
                {employees
                  .filter(
                    (e) =>
                      e.id === position.employeeId ||
                      !positions.some((p) => p.employee_id === e.id),
                  )
                  .map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.full_name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="flex gap-2">
            {positionId ? (
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => {
                  if (!confirm("Remove this position from the organogram?")) return;
                  void deleteOrganizationPosition({ data: { id: positionId } }).then(() => {
                    setPositionOpen(false);
                    setPositionId(null);
                    setPosition(positionDraft);
                    void refresh();
                  });
                }}
              >
                Remove
              </Button>
            ) : null}
            <Button
              className="flex-1"
              disabled={!position.title || positionSave.isPending}
              onClick={() => positionSave.mutate()}
            >
              {positionSave.isPending ? "Saving…" : positionId ? "Save position" : "Add position"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Label>{label}</Label>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}
function Organogram({
  positions,
  canManage,
  onEdit,
}: {
  positions: Position[];
  canManage: boolean;
  onEdit: (item: Position) => void;
}) {
  const roots = positions.filter(
    (p) => !p.parent_id || !positions.some((other) => other.id === p.parent_id),
  );
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card p-6">
      <div className="min-w-[720px] space-y-8">
        {roots.map((root) => (
          <OrgNode
            key={root.id}
            item={root}
            positions={positions}
            canManage={canManage}
            onEdit={onEdit}
          />
        ))}
      </div>
      {!positions.length ? (
        <div className="grid min-h-72 place-items-center text-center">
          <div>
            <Network className="mx-auto mb-3 size-9 text-muted-foreground" />
            <p className="font-semibold">Build the reporting structure</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Add the top position, then place departments and roles below it.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
function OrgNode({
  item,
  positions,
  canManage,
  onEdit,
}: {
  item: Position;
  positions: Position[];
  canManage: boolean;
  onEdit: (item: Position) => void;
}) {
  const children = positions.filter((p) => p.parent_id === item.id);
  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        disabled={!canManage}
        onClick={() => onEdit(item)}
        className="w-64 rounded-2xl border bg-white p-4 text-center shadow-sm transition enabled:hover:-translate-y-0.5 enabled:hover:shadow-md"
      >
        <span className="mx-auto mb-2 grid size-9 place-items-center rounded-xl bg-[#e8f7f9] text-[#127f96]">
          {item.employee_id ? <UserRound className="size-4" /> : <Building2 className="size-4" />}
        </span>
        <p className="font-semibold text-[#17243d]">{item.title}</p>
        <p className="text-xs text-muted-foreground">{item.department || "Organisation"}</p>
        <div className="mt-3 rounded-lg bg-accent p-2 text-sm">
          {item.full_name || "Vacant position"}
        </div>
      </button>
      {children.length ? (
        <>
          <div className="h-6 border-l" />
          <div className="flex items-start gap-5 border-t pt-6">
            {children.map((child) => (
              <OrgNode
                key={child.id}
                item={child}
                positions={positions}
                canManage={canManage}
                onEdit={onEdit}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
