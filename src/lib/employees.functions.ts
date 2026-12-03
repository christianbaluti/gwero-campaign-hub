import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "./auth.middleware";
import { validateContract } from "./input-contract";

type SerializableRow = Record<string, string | number | boolean | null>;

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character] ||
      character,
  );
}

function employeeAccess(
  user: { permissions: string[] },
  level: "view" | "manage" | "sensitive" = "view",
) {
  const permissions = user.permissions;
  const legacy = permissions.includes("hr.manage");
  const allowed =
    legacy ||
    (level === "view"
      ? ["employees.view", "employees.manage", "employees.sensitive"].some((permission) =>
          permissions.includes(permission),
        )
      : permissions.includes(level === "manage" ? "employees.manage" : "employees.sensitive"));
  if (!allowed) throw new Error("Permission denied");
}

export const getEmployeeDirectory = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    employeeAccess(context.user);
    const { getPool } = await import("./db.server");
    const db = getPool();
    const [employees] = await db.execute(
      `SELECT e.id,e.employee_number,e.full_name,e.email,e.phone,e.job_title,e.department,
              e.employment_type,e.status,e.start_date,e.user_id,u.status AS user_status,r.name AS role_name
         FROM employees e LEFT JOIN system_users u ON u.id=e.user_id LEFT JOIN roles r ON r.id=u.role_id
        ORDER BY e.status='active' DESC,e.full_name`,
    );
    const [positions] = await db.execute(
      `SELECT p.*,e.full_name,e.email,e.status AS employee_status
         FROM organization_positions p LEFT JOIN employees e ON e.id=p.employee_id
        ORDER BY p.position_order,p.title`,
    );
    const canManage =
      context.user.permissions.includes("employees.manage") ||
      context.user.permissions.includes("hr.manage");
    let roles: SerializableRow[] = [];
    if (canManage && context.user.permissions.includes("users.manage")) {
      const [rows] = await db.execute("SELECT id,name FROM roles ORDER BY name");
      roles = rows as SerializableRow[];
    }
    return {
      employees: employees as SerializableRow[],
      positions: positions as SerializableRow[],
      roles: roles as SerializableRow[],
      canManage,
      canInvite: context.user.permissions.includes("users.manage"),
    };
  });

export const saveEmployee = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (data: {
      id?: string;
      fullName: string;
      employeeNumber?: string;
      email?: string;
      phone?: string;
      jobTitle?: string;
      department?: string;
      employmentType: string;
      status: string;
      startDate?: string | null;
      managerEmployeeId?: string | null;
    }) => validateContract(data, "saveEmployee"),
  )
  .handler(async ({ data, context }) => {
    employeeAccess(context.user, "manage");
    const fullName = data.fullName.trim();
    const email = data.email?.trim().toLowerCase() || null;
    if (!fullName || fullName.length > 255) throw new Error("Enter the employee's full name.");
    if (!["full-time", "part-time", "contract", "internship"].includes(data.employmentType))
      throw new Error("Choose a valid employment type.");
    if (!["active", "probation", "leave", "exited"].includes(data.status))
      throw new Error("Choose a valid employee status.");
    if (email && !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(email))
      throw new Error("Enter a valid email address.");
    const { getPool } = await import("./db.server");
    const db = getPool();
    const id = data.id || randomUUID();
    if (data.managerEmployeeId === id) throw new Error("An employee cannot manage themselves.");
    if (data.managerEmployeeId) {
      const [managerRows] = await db.execute("SELECT id FROM employees WHERE id=? LIMIT 1", [
        data.managerEmployeeId,
      ]);
      if (!(managerRows as Array<{ id: string }>)[0])
        throw new Error("The manager no longer exists.");
      if (data.id) {
        const [cycleRows] = await db.execute(
          `WITH RECURSIVE managers AS (
             SELECT id,manager_employee_id FROM employees WHERE id=?
             UNION ALL SELECT e.id,e.manager_employee_id FROM employees e
             JOIN managers m ON e.id=m.manager_employee_id
           ) SELECT id FROM managers WHERE id=? LIMIT 1`,
          [data.managerEmployeeId, data.id],
        );
        if ((cycleRows as Array<{ id: string }>).length)
          throw new Error("An employee cannot report through themselves.");
      }
    }
    if (data.id) {
      await db.execute(
        `UPDATE employees SET full_name=?,employee_number=?,email=?,phone=?,job_title=?,department=?,
         employment_type=?,status=?,start_date=?,manager_employee_id=? WHERE id=?`,
        [
          fullName,
          data.employeeNumber?.trim() || null,
          email,
          data.phone?.trim() || null,
          data.jobTitle?.trim() || null,
          data.department?.trim() || null,
          data.employmentType,
          data.status,
          data.startDate || null,
          data.managerEmployeeId || null,
          id,
        ],
      );
    } else {
      await db.execute(
        `INSERT INTO employees (id,full_name,employee_number,email,phone,job_title,department,
         employment_type,status,start_date,manager_employee_id,currency)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,'MWK')`,
        [
          id,
          fullName,
          data.employeeNumber?.trim() || null,
          email,
          data.phone?.trim() || null,
          data.jobTitle?.trim() || null,
          data.department?.trim() || null,
          data.employmentType,
          data.status,
          data.startDate || null,
          data.managerEmployeeId || null,
        ],
      );
    }
    return { ok: true, id };
  });

export const saveOrganizationPosition = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (data: {
      id?: string;
      title: string;
      department?: string;
      parentId?: string | null;
      employeeId?: string | null;
      order?: number;
    }) => validateContract(data, "saveOrganizationPosition"),
  )
  .handler(async ({ data, context }) => {
    employeeAccess(context.user, "manage");
    const title = data.title.trim();
    if (!title || title.length > 255)
      throw new Error("Enter a position title of 255 characters or fewer.");
    if (data.id && data.parentId === data.id)
      throw new Error("A position cannot report to itself.");
    const { getPool } = await import("./db.server");
    const db = getPool();
    const id = data.id || randomUUID();
    if (data.parentId) {
      const [parentRows] = await db.execute(
        "SELECT id FROM organization_positions WHERE id=? LIMIT 1",
        [data.parentId],
      );
      if (!(parentRows as Array<{ id: string }>)[0])
        throw new Error("The reporting position no longer exists.");
      if (data.id) {
        const [cycleRows] = await db.execute(
          `WITH RECURSIVE ancestors AS (
             SELECT id,parent_id FROM organization_positions WHERE id=?
             UNION ALL SELECT p.id,p.parent_id FROM organization_positions p
             JOIN ancestors a ON p.id=a.parent_id
           ) SELECT id FROM ancestors WHERE id=? LIMIT 1`,
          [data.parentId, data.id],
        );
        if ((cycleRows as Array<{ id: string }>).length)
          throw new Error("A position cannot report through itself.");
      }
    }
    if (data.id)
      await db.execute(
        `UPDATE organization_positions SET title=?,department=?,parent_id=?,employee_id=?,position_order=? WHERE id=?`,
        [
          title,
          data.department?.trim() || null,
          data.parentId || null,
          data.employeeId || null,
          Math.round(data.order || 0),
          id,
        ],
      );
    else
      await db.execute(
        `INSERT INTO organization_positions (id,title,department,parent_id,employee_id,position_order,created_by)
         VALUES (?,?,?,?,?,?,?)`,
        [
          id,
          title,
          data.department?.trim() || null,
          data.parentId || null,
          data.employeeId || null,
          Math.round(data.order || 0),
          context.user.id,
        ],
      );
    if (data.employeeId)
      await db.execute(
        "UPDATE employees SET job_title=?,department=COALESCE(?,department) WHERE id=?",
        [title, data.department?.trim() || null, data.employeeId],
      );
    return { ok: true, id };
  });

export const deleteOrganizationPosition = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: { id: string }) => validateContract(data, "deleteOrganizationPosition"))
  .handler(async ({ data, context }) => {
    employeeAccess(context.user, "manage");
    const { getPool } = await import("./db.server");
    await getPool().execute("DELETE FROM organization_positions WHERE id=?", [data.id]);
    return { ok: true };
  });

export const getEmployeeWorkspace = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((data: { id: string }) => validateContract(data, "getEmployeeWorkspace"))
  .handler(async ({ data, context }) => {
    employeeAccess(context.user);
    const { getPool } = await import("./db.server");
    const db = getPool();
    const [employeeRows] = await db.execute(
      `SELECT e.*,u.status AS user_status,u.last_login_at,u.role_id,r.name AS role_name
       FROM employees e LEFT JOIN system_users u ON u.id=e.user_id LEFT JOIN roles r ON r.id=u.role_id
       WHERE e.id=? LIMIT 1`,
      [data.id],
    );
    const employee = (employeeRows as SerializableRow[])[0];
    if (!employee) throw new Error("Employee not found.");
    const userId = employee["user_id"] as string | null;
    const canManage =
      context.user.permissions.includes("employees.manage") ||
      context.user.permissions.includes("hr.manage");
    const canInspect = canManage || context.user.permissions.includes("employees.sensitive");
    const [tasks] = userId
      ? await db.execute(
          `SELECT DISTINCT t.id,t.title,t.status,t.priority,t.due_date,t.parent_id FROM tasks t
           JOIN task_assignees a ON a.task_id=t.id WHERE a.user_id=? ORDER BY t.created_at DESC LIMIT 100`,
          [userId],
        )
      : [[]];
    const [tenders] = userId
      ? await db.execute(
          `SELECT i.opportunity_type,i.opportunity_id,i.title AS work_item,i.status,i.due_at,
            CASE i.opportunity_type
              WHEN 'bid' THEN (SELECT title FROM bids WHERE id=i.opportunity_id)
              WHEN 'prequalification' THEN (SELECT title FROM prequalifications WHERE id=i.opportunity_id)
              ELSE (SELECT title FROM requests WHERE id=i.opportunity_id)
            END AS opportunity_title
           FROM opportunity_checklist_items i WHERE i.assignee_id=? ORDER BY i.updated_at DESC LIMIT 100`,
          [userId],
        )
      : [[]];
    const [documents] = userId
      ? await db.execute(
          `SELECT DISTINCT d.id,d.title,d.status,
             CASE WHEN d.owner_id=? THEN 'owner' ELSE a.access_level END AS access_level
           FROM documents d LEFT JOIN document_access a ON a.document_id=d.id AND a.user_id=?
           WHERE d.owner_id=? OR a.user_id=? ORDER BY d.updated_at DESC LIMIT 100`,
          [userId, userId, userId, userId],
        )
      : [[]];
    const sensitive =
      context.user.permissions.includes("employees.sensitive") ||
      context.user.permissions.includes("hr.manage");
    let payroll: SerializableRow[] = [];
    let accounts: SerializableRow[] = [];
    let mailboxes: SerializableRow[] = [];
    if (sensitive) {
      const [payrollRows] = await db.execute(
        `SELECT pi.*,pr.period,pr.pay_date,pr.status,pr.currency FROM payroll_items pi
         JOIN payroll_runs pr ON pr.id=pi.payroll_run_id WHERE pi.employee_id=? ORDER BY pr.pay_date DESC`,
        [data.id],
      );
      payroll = payrollRows as SerializableRow[];
      if (userId) {
        const [accountRows] = await db.execute(
          `SELECT pa.id,pa.portal_name,pa.category,pa.portal_url,pa.status FROM portal_accounts pa
           WHERE EXISTS (
             SELECT 1 FROM system_users u JOIN role_permissions rp ON rp.role_id=u.role_id
             JOIN permissions p ON p.id=rp.permission_id
             WHERE u.id=? AND p.permission_key='accounts.manage'
           ) ORDER BY pa.updated_at DESC`,
          [userId],
        );
        accounts = accountRows as SerializableRow[];
        const [mailboxRows] = await db.execute(
          `SELECT m.id,m.from_name,m.from_email,m.provider,ma.can_send,ma.can_manage,ma.is_default
           FROM mailbox_access ma JOIN mailboxes m ON m.id=ma.mailbox_id WHERE ma.user_id=? ORDER BY ma.is_default DESC,m.from_email`,
          [userId],
        );
        mailboxes = mailboxRows as SerializableRow[];
      }
    }
    let roles: SerializableRow[] = [];
    if (canManage && context.user.permissions.includes("users.manage")) {
      const [roleRows] = await db.execute("SELECT id,name FROM roles ORDER BY name");
      roles = roleRows as SerializableRow[];
    }
    return {
      employee,
      tasks: canInspect ? (tasks as SerializableRow[]) : [],
      tenders: canInspect ? (tenders as SerializableRow[]) : [],
      documents: canInspect ? (documents as SerializableRow[]) : [],
      payroll,
      accounts,
      mailboxes,
      sensitive,
      canInspect,
      roles,
      canManage,
      canInvite: canManage && context.user.permissions.includes("users.manage"),
    };
  });

export const inviteEmployeeUser = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: { employeeId: string; roleId: string }) =>
    validateContract(data, "inviteEmployeeUser"),
  )
  .handler(async ({ data, context }) => {
    employeeAccess(context.user, "manage");
    if (!context.user.permissions.includes("users.manage"))
      throw new Error("You cannot invite system users.");
    const { getPool } = await import("./db.server");
    const db = getPool();
    const [employeeRows] = await db.execute(
      "SELECT id,full_name,email,user_id FROM employees WHERE id=? LIMIT 1",
      [data.employeeId],
    );
    const employee = (
      employeeRows as Array<{
        id: string;
        full_name: string;
        email: string | null;
        user_id: string | null;
      }>
    )[0];
    if (!employee?.email) throw new Error("Add the employee's email address before inviting them.");
    const [roleRows] = await db.execute("SELECT id,name FROM roles WHERE id=? LIMIT 1", [
      data.roleId,
    ]);
    const selectedRole = (roleRows as Array<{ id: string; name: string }>)[0];
    if (!selectedRole) throw new Error("The selected role no longer exists.");
    if (selectedRole.name === "Administrator" && context.user.roleName !== "Administrator")
      throw new Error("Only an administrator can assign the Administrator role.");
    if (context.user.roleName !== "Administrator") {
      const [permissionRows] = await db.execute(
        `SELECT p.permission_key FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id
         WHERE rp.role_id=?`,
        [data.roleId],
      );
      if (
        (permissionRows as Array<{ permission_key: string }>).some(
          (item) => !context.user.permissions.includes(item.permission_key),
        )
      )
        throw new Error("You cannot assign a role with permissions you do not have.");
    }
    let userId = employee.user_id;
    if (!userId) {
      const [existingRows] = await db.execute(
        "SELECT id,status FROM system_users WHERE email=? LIMIT 1",
        [employee.email.toLowerCase()],
      );
      const existing = (existingRows as Array<{ id: string; status: string }>)[0];
      userId = existing?.id || randomUUID();
      if (existing)
        await db.execute("UPDATE system_users SET full_name=?,role_id=? WHERE id=?", [
          employee.full_name,
          data.roleId,
          userId,
        ]);
      else
        await db.execute(
          "INSERT INTO system_users (id,full_name,email,role_id,status,password_hash) VALUES (?,?,?,?,'invited',NULL)",
          [userId, employee.full_name, employee.email.toLowerCase(), data.roleId],
        );
      await db.execute("UPDATE employees SET user_id=? WHERE id=?", [userId, employee.id]);
      if (existing?.status === "active") return { ok: true, alreadyActive: true };
    }
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await db.execute("DELETE FROM user_invitations WHERE user_id=? AND accepted_at IS NULL", [
      userId,
    ]);
    await db.execute(
      `INSERT INTO user_invitations (id,user_id,employee_id,token_hash,expires_at,invited_by)
       VALUES (?,?,?,?,DATE_ADD(CURRENT_TIMESTAMP(3),INTERVAL 72 HOUR),?)`,
      [randomUUID(), userId, employee.id, tokenHash, context.user.id],
    );
    const origin = (process.env["APP_URL"] || "https://os.gwerosolutions.com").replace(/\/$/, "");
    const inviteUrl = `${origin}/accept-invite?token=${encodeURIComponent(token)}`;
    const [mailboxRows] = await db.execute(
      `SELECT m.id FROM mailbox_access ma JOIN mailboxes m ON m.id=ma.mailbox_id
       WHERE ma.user_id=? AND ma.can_send=TRUE ORDER BY ma.is_default DESC,m.is_default DESC LIMIT 1`,
      [context.user.id],
    );
    const mailboxId = (mailboxRows as Array<{ id: string }>)[0]?.id;
    if (!mailboxId)
      throw new Error("Connect a sending email account before inviting this employee.");
    const { sendSecureShareEmail } = await import("./secure-share-mail.server");
    await sendSecureShareEmail(db, {
      mailboxId,
      to: employee.email,
      subject: "You are invited to Gwero OS",
      html: `<p>Hello ${escapeHtml(employee.full_name)},</p><p>${escapeHtml(context.user.fullName)} invited you to Gwero OS. This secure link expires in 72 hours.</p><p><a href="${escapeHtml(inviteUrl)}">Set your password and activate your account</a></p>`,
      text: `You are invited to Gwero OS. Set your password within 72 hours: ${inviteUrl}`,
      messageId: `<invite-${userId}@gwero-os>`,
    });
    return { ok: true };
  });

export const getInvitation = createServerFn({ method: "GET" })
  .validator((data: { token: string }) => validateContract(data, "getInvitation"))
  .handler(async ({ data }) => {
    if (!/^[A-Za-z0-9_-]{40,100}$/.test(data.token))
      throw new Error("This invitation is invalid or has expired.");
    const hash = createHash("sha256").update(data.token).digest("hex");
    const { getPool } = await import("./db.server");
    const [rows] = await getPool().execute(
      `SELECT i.id,u.full_name,u.email FROM user_invitations i JOIN system_users u ON u.id=i.user_id
       WHERE i.token_hash=? AND i.accepted_at IS NULL AND i.expires_at>CURRENT_TIMESTAMP(3) LIMIT 1`,
      [hash],
    );
    const invite = (rows as Array<{ id: string; full_name: string; email: string }>)[0];
    if (!invite) throw new Error("This invitation is invalid or has expired.");
    return invite;
  });

export const acceptInvitation = createServerFn({ method: "POST" })
  .validator((data: { token: string; password: string }) =>
    validateContract(data, "acceptInvitation"),
  )
  .handler(async ({ data }) => {
    if (!/^[A-Za-z0-9_-]{40,100}$/.test(data.token))
      throw new Error("This invitation is invalid or has expired.");
    const hash = createHash("sha256").update(data.token).digest("hex");
    const { hashPassword } = await import("./auth.server");
    const passwordHash = await hashPassword(data.password);
    const { getPool } = await import("./db.server");
    const db = getPool();
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute(
        `SELECT id,user_id FROM user_invitations WHERE token_hash=? AND accepted_at IS NULL
         AND expires_at>CURRENT_TIMESTAMP(3) LIMIT 1 FOR UPDATE`,
        [hash],
      );
      const invite = (rows as Array<{ id: string; user_id: string }>)[0];
      if (!invite) throw new Error("This invitation is invalid or has expired.");
      await connection.execute(
        "UPDATE system_users SET password_hash=?,status='active' WHERE id=?",
        [passwordHash, invite.user_id],
      );
      await connection.execute(
        "UPDATE user_invitations SET accepted_at=CURRENT_TIMESTAMP(3) WHERE id=?",
        [invite.id],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    return { ok: true };
  });
