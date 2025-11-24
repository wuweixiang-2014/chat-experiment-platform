import type { Express } from "express";
import request from "supertest";
import { resetSupabase, seedTable, getTable, getOperationLog } from "../test-utils/fakeSupabase";

const fetchMock = jest.fn();

jest.mock("../config/supabase", () => {
  const fake = require("../test-utils/fakeSupabase");
  return {
    supabaseAdmin: fake.supabaseAdmin,
    supabaseClient: fake.supabaseClient,
    getSupabaseForUser: fake.getSupabaseForUser,
    default: {
      supabaseAdmin: fake.supabaseAdmin,
      supabaseClient: fake.supabaseClient,
      getSupabaseForUser: fake.getSupabaseForUser,
    },
  };
});

jest.mock("undici", () => ({
  fetch: (...args: any[]) => fetchMock(...args),
}));

type SubmissionRegistry = Record<string, { participant_id: string; study: string }>;

describe("Prolific end-to-end flow", () => {
  let app: Express | null = null;
  let submissionRegistry: SubmissionRegistry;
  let approvals: Array<{ id: string; payload: any }>;
  let returns: Array<{ id: string; payload: any }>;

  const getServer = (): Express => {
    if (!app) throw new Error("app not initialised");
    return app;
  };

  beforeAll(async () => {
    process.env.PROLIFIC_API_TOKEN = "test-token";
    process.env.PROLIFIC_ALLOWED_COMPLETION_HOSTS = "app.prolific.com";
    process.env.PROLIFIC_COMPLETION_URL_BASE = "https://app.prolific.com/submissions/complete?cc=";
    const module = await import("../app");
    app = module.default;
  });

  beforeEach(() => {
    jest.spyOn(global.Math, "random").mockReturnValue(0.05);
    resetSupabase();
    submissionRegistry = {};
    approvals = [];
    returns = [];
    fetchMock.mockReset().mockImplementation(async (input: any, options: any = {}) => {
      const url = typeof input === "string" ? new URL(input) : new URL(input.toString());
      const pathname = url.pathname;
      const jsonResponse = (payload: any, ok = true, status = 200) => ({
        ok,
        status,
        statusText: ok ? "OK" : "Error",
        headers: new Map([["content-type", "application/json"]]),
        text: async () => JSON.stringify(payload),
      });

      if (pathname.includes("/submissions/") && pathname.endsWith("/transition/")) {
        const submissionId = pathname.split("/").filter(Boolean)[1];
        const body = options.body ? JSON.parse(options.body) : {};
        if (body.action === "APPROVE") approvals.push({ id: submissionId, payload: body });
        if (body.action === "RETURN") returns.push({ id: submissionId, payload: body });
        return jsonResponse({});
      }

      if (pathname.includes("/submissions/")) {
        const submissionId = pathname.split("/").filter(Boolean).pop() as string;
        const record = submissionRegistry[submissionId];
        if (!record) {
          return jsonResponse({ error: "not found" }, false, 404);
        }
        return jsonResponse({ id: submissionId, ...record, status: "SUBMITTED" });
      }

      if (pathname.includes("/studies/")) {
        const studyId = pathname.split("/").filter(Boolean).pop() ?? "";
        return jsonResponse({
          id: studyId,
          completion_link: `https://app.prolific.com/submissions/complete?cc=${studyId}-CODE`,
          completion_code: `${studyId}-CODE`,
        });
      }

      return jsonResponse({});
    });

    seedTable("chatbot_avatars", [
      {
        id: "bot-1",
        name: "Test Bot",
        description: "Automated helper",
        active: true,
        created_at: new Date().toISOString(),
      },
    ]);
  });

  afterEach(() => {
    (Math.random as jest.MockedFunction<typeof Math.random>).mockRestore();
  });

  it("rejects untrusted Prolific completion URLs", async () => {
    const now = Date.now();
    const payload = {
      title: "Security Session",
      description: "invalid url test",
      capacity: 2,
      signup_open_at: new Date(now - 60_000).toISOString(),
      match_start_at: new Date(now + 60_000).toISOString(),
      chat_start_at: new Date(now + 120_000).toISOString(),
      chat_end_at: new Date(now + 180_000).toISOString(),
      prolific: {
        requires: true,
        study_id: "STUDY-SEC",
        completion_code: "SAFE123",
        completion_url: "https://evil.example.com/steal?cc=SAFE123",
      },
    };

    const res = await request(getServer()).post("/api/session/sessions").send(payload);
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual(
      expect.arrayContaining([expect.stringContaining("host not allowed")])
    );
  });

  it("creates session, enrolls Prolific participants, matches and syncs outcomes", async () => {
    const now = Date.now();
    const sessionPayload = {
      title: "Prolific Flow",
      description: "E2E flow",
      capacity: 0,
      allow_bot_fallback: true,
      signup_open_at: new Date(now - 60_000).toISOString(),
      match_start_at: new Date(now + 60_000).toISOString(),
      chat_start_at: new Date(now + 120_000).toISOString(),
      chat_end_at: new Date(now + 360_000).toISOString(),
      prolific: {
        requires: true,
        study_id: "STUDY-Z123",
        completion_code: "ZCODE",
        completion_url: "https://app.prolific.com/submissions/complete?cc=ZCODE",
      },
    };

    const createRes = await request(getServer()).post("/api/session/sessions").send(sessionPayload);
    expect(createRes.status).toBe(201);
    const sessionId: string = createRes.body.id;
    expect(sessionId).toBeTruthy();

    const participants = [
      { pid: "PID_A", submission: "SUB_A" },
      { pid: "PID_B", submission: "SUB_B" },
      { pid: "PID_C", submission: "SUB_C" },
    ];

    participants.forEach(p => {
      submissionRegistry[p.submission] = { participant_id: p.pid, study: "STUDY-Z123" };
    });

    const enrollmentIds: Record<string, string> = {};

    for (const participant of participants) {
      const res = await request(getServer())
        .post(`/api/session/sessions/${sessionId}/prolific/enroll`)
        .send({
          prolific_pid: participant.pid,
          prolific_submission_id: participant.submission,
          STUDY_ID: "STUDY-Z123",
          display_name: `Tester ${participant.pid}`,
        });
      expect(res.status).toBe(201);
      enrollmentIds[participant.pid] = res.body.enrollment.id;
    }

    for (const participant of participants) {
      const res = await request(getServer())
        .post(`/api/admin/enrollments/${enrollmentIds[participant.pid]}/confirm`)
        .send({});
      expect(res.status).toBe(200);
    }

    const matchRes = await request(getServer())
      .post("/api/admin/sessions/start")
      .send({ sessionId });
    expect(matchRes.status).toBe(200);

    const returnRes = await request(getServer())
      .post(`/api/admin/enrollments/${enrollmentIds["PID_B"]}/return`)
      .send({ feedback: "Incomplete task" });
    expect(returnRes.status).toBe(200);

    const matches = getTable("matches");
    expect(matches.length).toBe(2);
    const humanMatch = matches.find(match => match.participant_b);
    const botMatch = matches.find(match => match.is_bot_match);
    expect(humanMatch).toBeTruthy();
    expect(botMatch).toBeTruthy();
    expect(botMatch?.is_bot_match).toBe(true);
    expect(botMatch?.participant_b).toBeNull();
    expect(botMatch?.bot_id).toBeTruthy();

    const paired = new Set([humanMatch?.participant_a, humanMatch?.participant_b]);
    paired.forEach(id => expect(id && ["PID_A", "PID_B", "PID_C"].includes(id)).toBe(true));
    expect(paired.size).toBe(2);

    const enrollments = getTable("session_enrollments");
    const statusByPid: Record<string, string | undefined> = {};
    enrollments.forEach(enrollment => {
      statusByPid[enrollment.prolific_pid as string] = enrollment.status;
    });
    expect(statusByPid["PID_A"]).toBe("confirmed");
    expect(statusByPid["PID_C"]).toBe("confirmed");
    expect(statusByPid["PID_B"]).toBe("cancelled");

    expect(approvals.map(item => item.id).sort()).toEqual(["SUB_A", "SUB_B", "SUB_C"].sort());
    expect(returns.map(item => item.id)).toEqual(["SUB_B"]);

    const logs = getOperationLog();
    expect(logs.some(log => log.action === "insert" && log.table === "matches")).toBe(true);
  });
});




