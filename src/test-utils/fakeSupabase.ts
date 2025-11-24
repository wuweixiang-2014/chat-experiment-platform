import { randomUUID } from "crypto";

export type TableName =
  | "experiment_sessions"
  | "session_enrollments"
  | "profiles"
  | "matches"
  | "chatbot_avatars"
  | "chat_messages";

type Row = Record<string, any> & { id?: string };

type Filter = (row: Row) => boolean;

type CountOptions = { count?: "exact"; head?: boolean };

const databases: Record<TableName, Row[]> = {
  experiment_sessions: [],
  session_enrollments: [],
  profiles: [],
  matches: [],
  chatbot_avatars: [],
  chat_messages: [],
};

const operationLog: Array<{ action: string; table: TableName; payload?: any }> = [];

const authUsers = new Map<string, any>();

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function resolveField(row: Row, field: string): any {
  if (field.includes("->>")) {
    const [left, right] = field.split("->>");
    const base = resolveField(row, left);
    return base ? base[right] : undefined;
  }
  if (field.includes(".")) {
    const [first, ...rest] = field.split(".");
    return resolveField(row[first] || {}, rest.join("."));
  }
  return row[field];
}

class QueryBuilder {
  private readonly table: TableName;
  private filters: Filter[] = [];
  private limitValue: number | undefined;
  private orderField: string | undefined;
  private orderAscending = true;
  private pendingRows: Row[] | null = null;
  private countOpts: CountOptions | undefined;

  constructor(table: TableName) {
    this.table = table;
  }

  select(_columns: string = "*", options?: CountOptions) {
    this.countOpts = options;
    return this;
  }

  insert(values: Row | Row[]) {
    const rows = Array.isArray(values) ? values : [values];
    const inserted = rows.map(row => {
      const id = row.id || randomUUID();
      const now = new Date().toISOString();
      const stored: Row = { created_at: now, ...clone(row), id };
      databases[this.table].push(stored);
      operationLog.push({ action: "insert", table: this.table, payload: clone(stored) });
      return stored;
    });
    this.pendingRows = inserted;
    return this;
  }

  upsert(value: Row) {
    const id = value.id || randomUUID();
    const existing = databases[this.table].find(r => r.id === id);
    if (existing) {
      Object.assign(existing, value, { id });
      this.pendingRows = [existing];
      operationLog.push({ action: "upsert", table: this.table, payload: clone(existing) });
    } else {
      this.insert({ ...value, id });
    }
    return this;
  }

  update(values: Record<string, any>) {
    const rows = this.resolveRows();
    rows.forEach(row => Object.assign(row, values));
    this.pendingRows = rows;
    operationLog.push({ action: "update", table: this.table, payload: clone(values) });
    return this;
  }

  delete() {
    const rows = this.resolveRows();
    databases[this.table] = databases[this.table].filter(row => !rows.includes(row));
    this.pendingRows = rows;
    operationLog.push({ action: "delete", table: this.table, payload: clone(rows) });
    return this;
  }

  eq(field: string, value: any) {
    this.filters.push(row => resolveField(row, field) === value);
    return this;
  }

  not(field: string, operator: string, value: any) {
    if (operator === "is" && value === null) {
      this.filters.push(row => resolveField(row, field) !== null && resolveField(row, field) !== undefined);
    }
    return this;
  }

  gt(field: string, value: any) {
    this.filters.push(row => resolveField(row, field) > value);
    return this;
  }

  or(_expression: string) {
    return this;
  }

  limit(value: number) {
    this.limitValue = value;
    return this;
  }

  order(field: string, options?: { ascending?: boolean }) {
    this.orderField = field;
    this.orderAscending = options?.ascending !== false;
    return this;
  }

  maybeSingle() {
    const rows = this.finalRows();
    const data = rows.length > 0 ? clone(rows[0]) : null;
    return Promise.resolve({ data, error: null });
  }

  single() {
    const rows = this.finalRows();
    const row = rows[0] || null;
    if (!row) {
      return Promise.resolve({ data: null, error: { message: "not found" } });
    }
    return Promise.resolve({ data: clone(row), error: null });
  }

  then<TResult1 = any, TResult2 = never>(
    onFulfilled?: ((value: any) => TResult1 | PromiseLike<TResult1>) | undefined | null,
    onRejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | undefined | null,
  ) {
    return Promise.resolve(this.execute()).then(onFulfilled, onRejected);
  }

  private execute() {
    if (this.countOpts?.count === "exact" && this.countOpts?.head) {
      const rows = this.resolveRows();
      return { data: null, count: rows.length, error: null };
    }
    const rows = this.finalRows();
    return { data: clone(rows), error: null };
  }

  private finalRows(): Row[] {
    if (this.pendingRows) {
      const rows = this.pendingRows;
      this.pendingRows = null;
      return rows;
    }
    const rows = this.resolveRows();
    if (this.orderField) {
      rows.sort((a, b) => {
        const av = resolveField(a, this.orderField!);
        const bv = resolveField(b, this.orderField!);
        if (av === bv) return 0;
        if (av === undefined || av === null) return 1;
        if (bv === undefined || bv === null) return -1;
        return this.orderAscending ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1);
      });
    }
    if (typeof this.limitValue === "number") {
      return rows.slice(0, this.limitValue);
    }
    return rows;
  }

  private resolveRows(): Row[] {
    return databases[this.table].filter(row => this.filters.every(fn => fn(row)));
  }
}

function resetSupabase(): void {
  (Object.keys(databases) as TableName[]).forEach(table => {
    databases[table] = [];
  });
  operationLog.length = 0;
  authUsers.clear();
}

async function adminCreateUser({ email, password, user_metadata, email_confirm }: any) {
  const id = randomUUID();
  const user = { id, email, password, user_metadata, email_confirm, created_at: new Date().toISOString() };
  authUsers.set(id, user);
  operationLog.push({ action: "auth.createUser", table: "profiles", payload: clone(user) });
  return { data: { user }, error: null } as const;
}

const supabaseAdmin = {
  from(table: TableName) {
    return new QueryBuilder(table);
  },
  auth: {
    admin: {
      createUser: adminCreateUser,
      inviteUserByEmail: async (email: string, opts?: any) => {
        const password = `invite-${randomUUID()}`;
        return adminCreateUser({ email, password, user_metadata: opts?.data, email_confirm: false });
      },
      deleteUser: async (userId: string) => {
        authUsers.delete(userId);
        return { data: null, error: null } as const;
      },
      getUserById: async (userId: string) => {
        const user = authUsers.get(userId) || null;
        return { data: { user }, error: null } as const;
      },
      listUsers: async () => {
        return { data: { users: Array.from(authUsers.values()) }, error: null } as const;
      },
    },
  },
};

const supabaseClient = null as any;

function getSupabaseForUser() {
  return supabaseClient;
}

export function seedTable(table: TableName, rows: Row[]) {
  databases[table].push(...rows.map(row => ({ ...row })));
}

export function getTable(table: TableName): Row[] {
  return databases[table].map(row => clone(row));
}

export function getOperationLog() {
  return [...operationLog];
}

export { supabaseAdmin, supabaseClient, getSupabaseForUser, resetSupabase };

export default {
  supabaseAdmin,
  supabaseClient,
  getSupabaseForUser,
};
