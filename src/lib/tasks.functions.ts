import { createServerFn } from "@tanstack/react-start";
import { randomUUID } from "node:crypto";
import { authMiddleware } from "./auth.middleware";
import { validateContract } from "./input-contract";

const STATUSES = ["open", "in_progress", "blocked", "done"] as const;
const PRIORITIES = ["low", "medium", "high", "urgent"] as const;

function taskPermission(user: { permissions: string[] }, manage = false) {
  const canManage =
    user.permissions.includes("tasks.manage") || user.permissions.includes("operations.manage");
  if (manage && !canManage) throw new Error("You do not have permission to manage all tasks.");
  if (!canManage && !user.permissions.includes("tasks.view")) throw new Error("Permission denied");
  return canManage;
}

async function mayEditTask(
  db: Awaited<ReturnType<typeof import("./db.server").getPool>>,
  taskId: string,
  user: { id: string; permissions: string[] },
) {
  if (taskPermission(user)) return true;
  const [rows] = await db.execute(
    `SELECT t.id FROM tasks t LEFT JOIN task_assignees a ON a.task_id=t.id AND a.user_id=?
      WHERE t.id=? AND (t.created_by=? OR a.user_id=?) LIMIT 1`,
    [user.id, taskId, user.id, user.id],
  );
  return Boolean((rows as Array<{ id: string }>)[0]);
}

async function mayViewTask(
  db: Awaited<ReturnType<typeof import("./db.server").getPool>>,
  taskId: string,
  user: { id: string; permissions: string[] },
) {
  if (await mayEditTask(db, taskId, user)) return true;
  const [rows] = await db.execute(
    "SELECT task_id FROM task_mentions WHERE task_id=? AND user_id=? LIMIT 1",
    [taskId, user.id],
  );
  return Boolean((rows as Array<{ task_id: string }>)[0]);
}

export const getTaskWorkspace = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const canManage = taskPermission(context.user);
    const { getPool } = await import("./db.server");
    const db = getPool();
    const scope = canManage
      ? ""
      : `WHERE t.created_by=? OR EXISTS
          (SELECT 1 FROM task_assignees scope_a WHERE scope_a.task_id=t.id AND scope_a.user_id=?)
          OR EXISTS (SELECT 1 FROM task_mentions scope_m WHERE scope_m.task_id=t.id AND scope_m.user_id=?)`;
    const params = [canManage ? 1 : 0, context.user.id, context.user.id];
    if (!canManage) params.push(context.user.id, context.user.id, context.user.id);
    const [tasks] = await db.execute(
      `SELECT t.*, creator.full_name AS creator_name,
        GROUP_CONCAT(DISTINCT assignee.full_name ORDER BY assignee.full_name SEPARATOR ', ') AS assignee_names,
        GROUP_CONCAT(DISTINCT assignee.id ORDER BY assignee.full_name SEPARATOR ',') AS assignee_ids,
        (SELECT GROUP_CONCAT(m.user_id ORDER BY m.user_id SEPARATOR ',') FROM task_mentions m WHERE m.task_id=t.id) AS mention_ids,
        (?=1 OR t.created_by=? OR EXISTS
          (SELECT 1 FROM task_assignees edit_a WHERE edit_a.task_id=t.id AND edit_a.user_id=?)) AS can_edit,
        (SELECT COUNT(*) FROM tasks child WHERE child.parent_id=t.id) AS subtask_count,
        (SELECT COUNT(*) FROM tasks child WHERE child.parent_id=t.id AND child.status='done') AS completed_subtask_count
       FROM tasks t
       LEFT JOIN system_users creator ON creator.id=t.created_by
       LEFT JOIN task_assignees ta ON ta.task_id=t.id
       LEFT JOIN system_users assignee ON assignee.id=ta.user_id
       ${scope}
       GROUP BY t.id ORDER BY t.board_order, t.due_date IS NULL, t.due_date, t.created_at DESC`,
      params,
    );
    const [users] = await db.execute(
      "SELECT id, full_name, email FROM system_users WHERE status='active' ORDER BY full_name",
    );
    return { tasks, users, canManage, currentUserId: context.user.id };
  });

export const saveTask = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (data: {
      id?: string;
      title: string;
      notes?: string;
      parentId?: string | null;
      assigneeIds: string[];
      mentionIds?: string[];
      priority: string;
      status: string;
      dueDate?: string | null;
      entityType?: string;
      entityId?: string | null;
    }) => validateContract(data, "saveTask"),
  )
  .handler(async ({ data, context }) => {
    const canManage = taskPermission(context.user);
    const title = data.title.trim();
    if (!title || title.length > 255)
      throw new Error("Enter a task title of 255 characters or fewer.");
    if (!PRIORITIES.includes(data.priority as (typeof PRIORITIES)[number]))
      throw new Error("Choose a valid priority.");
    if (!STATUSES.includes(data.status as (typeof STATUSES)[number]))
      throw new Error("Choose a valid status.");
    const assigneeIds = [...new Set(data.assigneeIds)].filter(Boolean).slice(0, 50);
    const mentionIds = [...new Set(data.mentionIds || [])].filter(Boolean).slice(0, 50);
    const { getPool } = await import("./db.server");
    const db = getPool();
    if (!canManage) {
      if (!data.id && assigneeIds.some((userId) => userId !== context.user.id))
        throw new Error("Only a task manager can assign work to another person.");
      if (data.id) {
        const [currentRows] = await db.execute(
          "SELECT user_id FROM task_assignees WHERE task_id=? ORDER BY user_id",
          [data.id],
        );
        const current = (currentRows as Array<{ user_id: string }>).map((row) => row.user_id);
        const requested = [...assigneeIds].sort();
        if (
          current.length !== requested.length ||
          current.some((id, index) => id !== requested[index])
        )
          throw new Error("Only a task manager can change task assignments.");
      }
    }
    if (data.id && !(await mayEditTask(db, data.id, context.user)))
      throw new Error("You cannot edit this task.");
    if (data.parentId) {
      const [parentRows] = await db.execute("SELECT id FROM tasks WHERE id=? LIMIT 1", [
        data.parentId,
      ]);
      if (!(parentRows as Array<{ id: string }>)[0])
        throw new Error("The parent task no longer exists.");
      if (data.id) {
        const [cycleRows] = await db.execute(
          `WITH RECURSIVE ancestors AS (
             SELECT id,parent_id FROM tasks WHERE id=?
             UNION ALL SELECT t.id,t.parent_id FROM tasks t JOIN ancestors a ON t.id=a.parent_id
           ) SELECT id FROM ancestors WHERE id=? LIMIT 1`,
          [data.parentId, data.id],
        );
        if ((cycleRows as Array<{ id: string }>).length)
          throw new Error("A task cannot contain itself.");
      }
    }
    const participantIds = [...new Set([...assigneeIds, ...mentionIds])];
    if (participantIds.length) {
      const placeholders = participantIds.map(() => "?").join(",");
      const [validUsers] = await db.execute(
        `SELECT id FROM system_users WHERE status='active' AND id IN (${placeholders})`,
        participantIds,
      );
      if ((validUsers as unknown[]).length !== participantIds.length)
        throw new Error("One or more selected people are unavailable.");
    }
    const id = data.id || randomUUID();
    const connection = await db.getConnection();
    let newAssignees: string[] = [];
    let newMentions: string[] = [];
    const notificationIds: string[] = [];
    try {
      await connection.beginTransaction();
      const [existingRows] = await connection.execute(
        "SELECT user_id FROM task_assignees WHERE task_id=?",
        [id],
      );
      const existing = new Set((existingRows as Array<{ user_id: string }>).map((r) => r.user_id));
      newAssignees = assigneeIds.filter((userId) => !existing.has(userId));
      const [existingMentionRows] = await connection.execute(
        "SELECT user_id FROM task_mentions WHERE task_id=?",
        [id],
      );
      const existingMentions = new Set(
        (existingMentionRows as Array<{ user_id: string }>).map((row) => row.user_id),
      );
      newMentions = mentionIds.filter((userId) => !existingMentions.has(userId));
      if (data.id) {
        await connection.execute(
          `UPDATE tasks SET title=?,notes=?,parent_id=?,priority=?,status=?,due_date=?,entity_type=?,entity_id=?,
             completed_at=IF(?='done',COALESCE(completed_at,CURRENT_TIMESTAMP(3)),NULL) WHERE id=?`,
          [
            title,
            data.notes?.trim() || null,
            data.parentId || null,
            data.priority,
            data.status,
            data.dueDate || null,
            data.entityType || "general",
            data.entityId || null,
            data.status,
            id,
          ],
        );
      } else {
        await connection.execute(
          `INSERT INTO tasks (id,title,notes,parent_id,priority,status,due_date,entity_type,entity_id,created_by,completed_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,IF(?='done',CURRENT_TIMESTAMP(3),NULL))`,
          [
            id,
            title,
            data.notes?.trim() || null,
            data.parentId || null,
            data.priority,
            data.status,
            data.dueDate || null,
            data.entityType || "general",
            data.entityId || null,
            context.user.id,
            data.status,
          ],
        );
      }
      await connection.execute("DELETE FROM task_assignees WHERE task_id=?", [id]);
      for (const userId of assigneeIds)
        await connection.execute(
          "INSERT INTO task_assignees (task_id,user_id,assigned_by) VALUES (?,?,?)",
          [id, userId, context.user.id],
        );
      await connection.execute("DELETE FROM task_mentions WHERE task_id=?", [id]);
      for (const userId of mentionIds)
        await connection.execute(
          "INSERT INTO task_mentions (task_id,user_id,mentioned_by) VALUES (?,?,?)",
          [id, userId, context.user.id],
        );
      await connection.execute(
        "INSERT INTO task_activity (id,task_id,actor_id,activity_type,body) VALUES (?,?,?,?,?)",
        [
          randomUUID(),
          id,
          context.user.id,
          data.id ? "updated" : "created",
          data.id ? "Task updated" : "Task created",
        ],
      );
      for (const userId of newAssignees) {
        if (userId === context.user.id) continue;
        const notificationId = randomUUID();
        notificationIds.push(notificationId);
        await connection.execute(
          `INSERT INTO notifications (id,user_id,notification_type,title,body,action_url,entity_type,entity_id)
           VALUES (?,?, 'task_assigned', ?, ?, '/tasks', 'task', ?)`,
          [
            notificationId,
            userId,
            `Task assigned: ${title}`,
            `${context.user.fullName} assigned this task to you.`,
            id,
          ],
        );
      }
      for (const userId of newMentions) {
        if (userId === context.user.id || newAssignees.includes(userId)) continue;
        const notificationId = randomUUID();
        notificationIds.push(notificationId);
        await connection.execute(
          `INSERT INTO notifications (id,user_id,notification_type,title,body,action_url,entity_type,entity_id)
           VALUES (?,?, 'task_mentioned', ?, ?, '/tasks', 'task', ?)`,
          [
            notificationId,
            userId,
            `Mentioned on task: ${title}`,
            `${context.user.fullName} tagged you on this task.`,
            id,
          ],
        );
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    if (notificationIds.length) {
      const { sendPendingNotificationEmails } = await import("./notifications.server");
      void sendPendingNotificationEmails({ notificationIds, ignoreDelay: true }).catch((error) =>
        console.error("Task assignment email failed", error),
      );
    }
    return { ok: true, id };
  });

export const moveTask = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: { id: string; status: string; boardOrder: number }) =>
    validateContract(data, "moveTask"),
  )
  .handler(async ({ data, context }) => {
    if (!STATUSES.includes(data.status as (typeof STATUSES)[number]))
      throw new Error("Invalid status.");
    const { getPool } = await import("./db.server");
    const db = getPool();
    if (!(await mayEditTask(db, data.id, context.user)))
      throw new Error("You cannot move this task.");
    await db.execute(
      `UPDATE tasks SET status=?,board_order=?,completed_at=IF(?='done',COALESCE(completed_at,CURRENT_TIMESTAMP(3)),NULL) WHERE id=?`,
      [data.status, Math.max(0, Math.round(data.boardOrder)), data.status, data.id],
    );
    await db.execute(
      "INSERT INTO task_activity (id,task_id,actor_id,activity_type,body) VALUES (?,?,?,?,?)",
      [
        randomUUID(),
        data.id,
        context.user.id,
        "status_changed",
        `Moved to ${data.status.replaceAll("_", " ")}`,
      ],
    );
    return { ok: true };
  });

export const addTaskComment = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: { taskId: string; body: string }) => validateContract(data, "addTaskComment"))
  .handler(async ({ data, context }) => {
    const body = data.body.trim();
    if (!body || body.length > 5000)
      throw new Error("Enter a comment of 5,000 characters or fewer.");
    const { getPool } = await import("./db.server");
    const db = getPool();
    if (!(await mayViewTask(db, data.taskId, context.user)))
      throw new Error("You cannot comment on this task.");
    await db.execute(
      "INSERT INTO task_activity (id,task_id,actor_id,activity_type,body) VALUES (?,?,?,?,?)",
      [randomUUID(), data.taskId, context.user.id, "comment", body],
    );
    return { ok: true };
  });

export const getTaskActivity = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((data: { taskId: string }) => validateContract(data, "getTaskActivity"))
  .handler(async ({ data, context }) => {
    const { getPool } = await import("./db.server");
    const db = getPool();
    if (!(await mayViewTask(db, data.taskId, context.user)))
      throw new Error("You cannot view this task.");
    const [rows] = await db.execute(
      `SELECT a.*,u.full_name AS actor_name FROM task_activity a
       LEFT JOIN system_users u ON u.id=a.actor_id WHERE a.task_id=? ORDER BY a.created_at DESC LIMIT 100`,
      [data.taskId],
    );
    return rows;
  });

export const deleteTask = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: { id: string }) => validateContract(data, "deleteTask"))
  .handler(async ({ data, context }) => {
    const { getPool } = await import("./db.server");
    const db = getPool();
    if (!(await mayEditTask(db, data.id, context.user)))
      throw new Error("You cannot delete this task.");
    const [descendantRows] = await db.execute(
      `WITH RECURSIVE descendants AS (
         SELECT id,0 AS depth FROM tasks WHERE id=?
         UNION ALL SELECT child.id,parent.depth+1 FROM tasks child JOIN descendants parent ON child.parent_id=parent.id
       ) SELECT id FROM descendants ORDER BY depth DESC`,
      [data.id],
    );
    for (const row of descendantRows as Array<{ id: string }>)
      await db.execute("DELETE FROM tasks WHERE id=?", [row.id]);
    return { ok: true };
  });
