import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calendar, CheckCircle2, CircleDot, GripVertical, Plus, Trash2, Users } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import {
  addTaskComment,
  deleteTask,
  getTaskActivity,
  getTaskWorkspace,
  moveTask,
  saveTask,
} from "@/lib/tasks.functions";

export const Route = createFileRoute("/tasks")({ component: TasksPage });
type Task = {
  id: string;
  title: string;
  notes: string | null;
  parent_id: string | null;
  priority: string;
  status: string;
  due_date: string | null;
  entity_type: string;
  entity_id: string | null;
  assignee_ids: string | null;
  assignee_names: string | null;
  mention_ids: string | null;
  creator_name: string | null;
  subtask_count: number;
  completed_subtask_count: number;
  can_edit: number;
};
type User = { id: string; full_name: string; email: string };
const columns = [
  { id: "open", label: "To do", tone: "bg-slate-100 text-slate-700" },
  { id: "in_progress", label: "In progress", tone: "bg-sky-50 text-sky-700" },
  { id: "blocked", label: "Blocked", tone: "bg-amber-50 text-amber-700" },
  { id: "done", label: "Done", tone: "bg-emerald-50 text-emerald-700" },
];
const emptyDraft = {
  title: "",
  notes: "",
  parentId: "",
  assigneeIds: [] as string[],
  mentionIds: [] as string[],
  priority: "medium",
  status: "open",
  dueDate: "",
  entityType: "general",
  entityId: "",
};

function TasksPage() {
  const qc = useQueryClient();
  const workspace = useQuery({ queryKey: ["task-workspace"], queryFn: () => getTaskWorkspace() });
  const [draft, setDraft] = useState(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [detail, setDetail] = useState<Task | null>(null);
  const [comment, setComment] = useState("");
  const [search, setSearch] = useState("");
  const tasks = useMemo(() => (workspace.data?.tasks || []) as Task[], [workspace.data?.tasks]);
  const users = (workspace.data?.users || []) as User[];
  const roots = useMemo(
    () =>
      tasks.filter(
        (task) => !task.parent_id && task.title.toLowerCase().includes(search.toLowerCase()),
      ),
    [tasks, search],
  );
  const activity = useQuery({
    queryKey: ["task-activity", detail?.id],
    enabled: Boolean(detail),
    queryFn: () => getTaskActivity({ data: { taskId: detail!.id } }),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["task-workspace"] });
  const saver = useMutation({
    mutationFn: () =>
      saveTask({
        data: {
          ...draft,
          ...(editingId ? { id: editingId } : {}),
          parentId: draft.parentId || null,
          dueDate: draft.dueDate || null,
          entityId: draft.entityId || null,
        },
      }),
    onSuccess: () => {
      toast.success(editingId ? "Task updated" : "Task created");
      setFormOpen(false);
      setEditingId(null);
      setDraft(emptyDraft);
      void refresh();
    },
    onError: (error) => toast.error(error.message),
  });
  const mover = useMutation({
    mutationFn: (data: { id: string; status: string; boardOrder: number }) => moveTask({ data }),
    onSuccess: () => void refresh(),
    onError: (error) => toast.error(error.message),
  });
  const openTask = (task?: Task, parentId = "") => {
    setEditingId(task?.id || null);
    setDraft(
      task
        ? {
            title: task.title,
            notes: task.notes || "",
            parentId: task.parent_id || "",
            assigneeIds: task.assignee_ids?.split(",").filter(Boolean) || [],
            mentionIds: task.mention_ids?.split(",").filter(Boolean) || [],
            priority: task.priority,
            status: task.status,
            dueDate: task.due_date?.slice(0, 10) || "",
            entityType: task.entity_type || "general",
            entityId: task.entity_id || "",
          }
        : { ...emptyDraft, parentId },
    );
    setFormOpen(true);
  };
  return (
    <AppShell
      title="Tasks & activities"
      description="Assign accountable work, break it into subtasks and move it across the team board."
      actions={
        <Button onClick={() => openTask()}>
          <Plus className="mr-2 size-4" />
          New task
        </Button>
      }
    >
      <QueryState error={workspace.error} retry={() => void workspace.refetch()} />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4">
        <div>
          <p className="font-semibold text-[#17243d]">Team activity board</p>
          <p className="text-sm text-muted-foreground">
            Drag tasks between columns. Open one for subtasks and discussion.
          </p>
        </div>
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Find a task"
          className="w-full sm:w-72"
        />
      </div>
      <div className="grid gap-4 xl:grid-cols-4">
        {columns.map((column) => {
          const items = roots.filter((task) => task.status === column.id);
          return (
            <section
              key={column.id}
              className="min-h-[360px] rounded-2xl border bg-card/70 p-3"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const id = e.dataTransfer.getData("text/task-id");
                if (id) mover.mutate({ id, status: column.id, boardOrder: items.length });
              }}
            >
              <div className="mb-3 flex items-center justify-between px-1">
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${column.tone}`}>
                  {column.label}
                </span>
                <span className="text-xs text-muted-foreground">{items.length}</span>
              </div>
              <div className="space-y-3">
                {items.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    subtasks={tasks.filter((item) => item.parent_id === task.id)}
                    onOpen={() => setDetail(task)}
                    onEdit={task.can_edit ? () => openTask(task) : undefined}
                    onSubtask={task.can_edit ? () => openTask(undefined, task.id) : undefined}
                  />
                ))}
              </div>
              {!items.length ? (
                <div className="grid min-h-28 place-items-center rounded-xl border border-dashed text-xs text-muted-foreground">
                  Drop tasks here
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editingId ? "Edit task" : draft.parentId ? "Add subtask" : "Create task"}
            </DialogTitle>
            <DialogDescription>
              New assignees receive an in-app notification and email.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label>Task</Label>
              <Input
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </div>
            <div>
              <Label>Priority</Label>
              <Select
                value={draft.priority}
                onValueChange={(value) => setDraft({ ...draft, priority: value })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["low", "medium", "high", "urgent"].map((value) => (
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
                value={draft.status}
                onValueChange={(value) => setDraft({ ...draft, status: value })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {columns.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Due date</Label>
              <Input
                type="date"
                value={draft.dueDate}
                onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })}
              />
            </div>
            <div>
              <Label>Parent task</Label>
              <Select
                value={draft.parentId || "none"}
                onValueChange={(value) =>
                  setDraft({ ...draft, parentId: value === "none" ? "" : value })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No parent task</SelectItem>
                  {tasks
                    .filter((item) => item.id !== editingId && !item.parent_id)
                    .map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.title}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label>Assignees</Label>
              <div className="mt-2 grid max-h-44 gap-2 overflow-y-auto rounded-xl border p-3 sm:grid-cols-2">
                {users.map((user) => (
                  <label
                    key={user.id}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-accent"
                  >
                    <input
                      type="checkbox"
                      checked={draft.assigneeIds.includes(user.id)}
                      onChange={() =>
                        setDraft({
                          ...draft,
                          assigneeIds: draft.assigneeIds.includes(user.id)
                            ? draft.assigneeIds.filter((id) => id !== user.id)
                            : [...draft.assigneeIds, user.id],
                        })
                      }
                    />
                    <span>
                      <span className="block text-sm font-medium">{user.full_name}</span>
                      <span className="block text-xs text-muted-foreground">{user.email}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2">
              <Label>Instructions or notes</Label>
              <Textarea
                rows={4}
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              />
            </div>
          </div>
          <div className="sm:col-span-2">
            <Label>Tag and notify</Label>
            <p className="mt-1 text-xs text-muted-foreground">
              Tagged people are notified by email but are not responsible for completing the task.
            </p>
            <div className="mt-2 grid max-h-36 gap-2 overflow-y-auto rounded-xl border p-3 sm:grid-cols-2">
              {users.map((user) => (
                <label
                  key={user.id}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-accent"
                >
                  <input
                    type="checkbox"
                    checked={draft.mentionIds.includes(user.id)}
                    onChange={() =>
                      setDraft({
                        ...draft,
                        mentionIds: draft.mentionIds.includes(user.id)
                          ? draft.mentionIds.filter((id) => id !== user.id)
                          : [...draft.mentionIds, user.id],
                      })
                    }
                  />
                  <span className="text-sm font-medium">{user.full_name}</span>
                </label>
              ))}
            </div>
          </div>
          <Button disabled={!draft.title.trim() || saver.isPending} onClick={() => saver.mutate()}>
            {saver.isPending ? "Saving…" : "Save task"}
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(detail)} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{detail?.title}</DialogTitle>
            <DialogDescription>{detail?.assignee_names || "Unassigned"}</DialogDescription>
          </DialogHeader>
          {detail ? (
            <>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-accent px-2 py-1">{detail.priority} priority</span>
                {detail.due_date ? (
                  <span className="rounded-full bg-accent px-2 py-1">
                    Due {new Date(detail.due_date).toLocaleDateString()}
                  </span>
                ) : null}
              </div>
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                {detail.notes || "No instructions added."}
              </p>
              <div className="flex gap-2">
                {detail.can_edit ? (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => {
                        openTask(detail);
                        setDetail(null);
                      }}
                    >
                      Edit
                    </Button>
                    <Button variant="outline" onClick={() => openTask(undefined, detail.id)}>
                      <Plus className="mr-2 size-4" />
                      Subtask
                    </Button>
                    <Button
                      variant="ghost"
                      className="ml-auto text-destructive"
                      onClick={() => {
                        if (confirm("Delete this task and all its subtasks?"))
                          void deleteTask({ data: { id: detail.id } }).then(() => {
                            setDetail(null);
                            void refresh();
                          });
                      }}
                    >
                      <Trash2 className="mr-2 size-4" />
                      Delete
                    </Button>
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    You were tagged for visibility.
                  </span>
                )}
              </div>
              <div className="border-t pt-4">
                <Label>Activity and discussion</Label>
                <div className="mt-3 flex gap-2">
                  <Input
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Add an update…"
                  />
                  <Button
                    disabled={!comment.trim()}
                    onClick={() =>
                      void addTaskComment({ data: { taskId: detail.id, body: comment } }).then(
                        () => {
                          setComment("");
                          void qc.invalidateQueries({ queryKey: ["task-activity", detail.id] });
                        },
                      )
                    }
                  >
                    Post
                  </Button>
                </div>
                <div className="mt-4 max-h-64 space-y-3 overflow-y-auto">
                  {(
                    (activity.data || []) as Array<{
                      id: string;
                      actor_name: string | null;
                      body: string | null;
                      created_at: string;
                    }>
                  ).map((item) => (
                    <div key={item.id} className="rounded-xl bg-accent/60 p-3 text-sm">
                      <div className="flex justify-between gap-3">
                        <span className="font-medium">{item.actor_name || "System"}</span>
                        <time className="text-xs text-muted-foreground">
                          {new Date(item.created_at).toLocaleString()}
                        </time>
                      </div>
                      <p className="mt-1 text-muted-foreground">{item.body}</p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}

function TaskCard({
  task,
  subtasks,
  onOpen,
  onEdit,
  onSubtask,
}: {
  task: Task;
  subtasks: Task[];
  onOpen: () => void;
  onEdit: (() => void) | undefined;
  onSubtask: (() => void) | undefined;
}) {
  const priority =
    task.priority === "urgent"
      ? "bg-rose-500"
      : task.priority === "high"
        ? "bg-amber-500"
        : task.priority === "medium"
          ? "bg-sky-500"
          : "bg-slate-300";
  return (
    <article
      draggable={Boolean(onEdit)}
      onDragStart={(e) => {
        if (!onEdit) return;
        e.dataTransfer.setData("text/task-id", task.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className="group rounded-xl border bg-white p-3 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
    >
      <button className="w-full text-left" onClick={onOpen}>
        <div className="flex items-start gap-2">
          <GripVertical className="mt-0.5 size-4 shrink-0 cursor-grab text-slate-300" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className={`size-2 rounded-full ${priority}`} />
              <h3 className="line-clamp-2 text-sm font-semibold text-[#17243d]">{task.title}</h3>
            </div>
            {task.assignee_names ? (
              <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                <Users className="size-3" />
                {task.assignee_names}
              </p>
            ) : null}
            {task.due_date ? (
              <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                <Calendar className="size-3" />
                {new Date(task.due_date).toLocaleDateString()}
              </p>
            ) : null}
          </div>
        </div>
      </button>
      {subtasks.length ? (
        <div className="mt-3 border-t pt-2">
          <div className="mb-2 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Subtasks</span>
            <span>
              {subtasks.filter((item) => item.status === "done").length}/{subtasks.length}
            </span>
          </div>
          {subtasks.slice(0, 3).map((item) => (
            <div key={item.id} className="flex items-center gap-2 py-1 text-xs">
              {item.status === "done" ? (
                <CheckCircle2 className="size-3.5 text-emerald-600" />
              ) : (
                <CircleDot className="size-3.5 text-slate-400" />
              )}
              <span className={item.status === "done" ? "line-through text-muted-foreground" : ""}>
                {item.title}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      <div className="mt-3 flex items-center justify-between border-t pt-2">
        {onSubtask ? (
          <button className="text-xs font-medium text-primary" onClick={onSubtask}>
            + Subtask
          </button>
        ) : (
          <span />
        )}
        {onEdit ? (
          <button
            className="text-xs text-muted-foreground opacity-0 transition group-hover:opacity-100"
            onClick={onEdit}
          >
            Edit
          </button>
        ) : null}
      </div>
    </article>
  );
}
