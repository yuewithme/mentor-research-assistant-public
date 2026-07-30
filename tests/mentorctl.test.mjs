import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  CLI_EXIT_CODES,
  runMentorCli,
} from "../lib/cli/mentorctl.ts";

function sink() {
  let value = "";
  return {
    stream: { write: (chunk) => (value += chunk) },
    read: () => value,
    json: () => JSON.parse(value),
  };
}

test("doctor checks the API and no-send invariant with JSON output", async () => {
  const stdout = sink();
  const stderr = sink();
  let requestedUrl;
  const exitCode = await runMentorCli(["doctor"], {
    env: { MENTOR_API_BASE_URL: "https://mentor.example/" },
    stdout: stdout.stream,
    stderr: stderr.stream,
    fetchImpl: async (url) => {
      requestedUrl = url;
      return Response.json({
        status: "ok",
        service: "mentor-research-assistant",
        emailSendingEnabled: false,
      });
    },
  });

  assert.equal(exitCode, CLI_EXIT_CODES.success);
  assert.equal(requestedUrl, "https://mentor.example/api/health");
  assert.equal(stderr.read(), "");
  assert.deepEqual(stdout.json(), {
    ok: true,
    command: "doctor",
    data: {
      baseUrl: "https://mentor.example",
      status: "ok",
      service: "mentor-research-assistant",
      emailSendingEnabled: false,
    },
  });
});

test("mentor list encodes filters and validates the response", async () => {
  const stdout = sink();
  let requestedUrl;
  const exitCode = await runMentorCli(
    [
      "--base-url",
      "http://127.0.0.1:8787",
      "mentors",
      "list",
      "--institution",
      "浙江大学",
      "--identity-status",
      "confirmed",
    ],
    {
      stdout: stdout.stream,
      stderr: sink().stream,
      fetchImpl: async (url) => {
        requestedUrl = url;
        return Response.json({
          mentors: [
            {
              id: "mentor-1",
              name: "测试导师",
              institution: "浙江大学",
            },
          ],
        });
      },
    },
  );

  assert.equal(exitCode, CLI_EXIT_CODES.success);
  assert.equal(
    requestedUrl,
    "http://127.0.0.1:8787/api/mentors?institution=%E6%B5%99%E6%B1%9F%E5%A4%A7%E5%AD%A6&identityStatus=confirmed",
  );
  assert.equal(stdout.json().command, "mentors.list");
});

test("uses stable exit codes for configuration, network, and API failures", async () => {
  const invalidUrl = sink();
  assert.equal(
    await runMentorCli(["--base-url", "file:///tmp/api", "doctor"], {
      stdout: sink().stream,
      stderr: invalidUrl.stream,
    }),
    CLI_EXIT_CODES.configuration,
  );
  assert.equal(invalidUrl.json().error.code, "invalid_base_url");

  const network = sink();
  assert.equal(
    await runMentorCli(["doctor"], {
      stdout: sink().stream,
      stderr: network.stream,
      fetchImpl: async () => {
        throw new Error("secret transport detail");
      },
    }),
    CLI_EXIT_CODES.network,
  );
  assert.equal(network.json().error.code, "network_error");
  assert.doesNotMatch(network.read(), /secret transport detail/);

  const api = sink();
  assert.equal(
    await runMentorCli(["progress"], {
      stdout: sink().stream,
      stderr: api.stream,
      fetchImpl: async () =>
        Response.json(
          { error: "database_unavailable", message: "Try again later." },
          { status: 503 },
        ),
    }),
    CLI_EXIT_CODES.api,
  );
  assert.deepEqual(api.json().error, {
    code: "database_unavailable",
    message: "Try again later.",
    details: { status: 503 },
  });

  const grounding = sink();
  assert.equal(
    await runMentorCli(["progress"], {
      stdout: sink().stream,
      stderr: grounding.stream,
      fetchImpl: async () =>
        Response.json(
          {
            error: "ungrounded_draft",
            message: "Draft failed grounding.",
            factualWarnings: ["missing paper basis"],
            firstPersonWarnings: [],
          },
          { status: 422 },
        ),
    }),
    CLI_EXIT_CODES.api,
  );
  assert.deepEqual(grounding.json().error.details, {
    status: 422,
    factualWarnings: ["missing paper basis"],
    firstPersonWarnings: [],
  });
});

test("CLI exposes no email send command", async () => {
  const source = await readFile(
    new URL("../lib/cli/mentorctl.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /\.command\(["'](?:send|email-send|mail)/i);
  assert.doesNotMatch(source, /nodemailer|smtp|sendgrid|mailgun|resend\./i);
});

test("missing and unknown commands use the usage exit code", async () => {
  const missing = sink();
  assert.equal(
    await runMentorCli([], {
      stdout: sink().stream,
      stderr: missing.stream,
    }),
    CLI_EXIT_CODES.usage,
  );
  assert.equal(missing.json().error.code, "invalid_usage");

  const unknown = sink();
  assert.equal(
    await runMentorCli(["send-email"], {
      stdout: sink().stream,
      stderr: unknown.stream,
    }),
    CLI_EXIT_CODES.usage,
  );
  assert.equal(unknown.json().error.code, "invalid_usage");
});

test("workflow discovery resumes from its local checkpoint", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mentorctl-workflow-"));
  const statePath = join(directory, "state.json");
  try {
    assert.equal(
      await runMentorCli(
        [
          "workflow",
          "init",
          "--state",
          statePath,
          "--institution",
          "浙江大学",
          "--keywords",
          "AI,multimodal",
        ],
        { stdout: sink().stream, stderr: sink().stream },
      ),
      CLI_EXIT_CODES.success,
    );
    let requests = 0;
    const fetchImpl = async (_url, init) => {
      requests += 1;
      assert.equal(init.method, "POST");
      const body = JSON.parse(init.body);
      assert.equal(body.institutionQuery, "浙江大学");
      return Response.json({
        search: {
          id: "search-1",
          status: "completed",
          resultCount: 2,
          sourcesQueried: ["crossref"],
          sourceErrors: [],
        },
        candidates: [],
      });
    };
    const first = sink();
    assert.equal(
      await runMentorCli(["workflow", "discover", "--state", statePath], {
        stdout: first.stream,
        stderr: sink().stream,
        fetchImpl,
      }),
      CLI_EXIT_CODES.success,
    );
    assert.equal(first.json().data.resumed, false);

    const resumed = sink();
    assert.equal(
      await runMentorCli(["workflow", "discover", "--state", statePath], {
        stdout: resumed.stream,
        stderr: sink().stream,
        fetchImpl,
      }),
      CLI_EXIT_CODES.success,
    );
    assert.equal(resumed.json().data.resumed, true);
    assert.equal(requests, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("workflow refuses incomplete Codex attribution and imports only approved rows", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mentorctl-review-"));
  const statePath = join(directory, "state.json");
  const worksheetPath = join(directory, "papers.json");
  try {
    await runMentorCli(
      [
        "workflow",
        "init",
        "--state",
        statePath,
        "--institution",
        "浙江大学",
        "--keywords",
        "AI",
      ],
      { stdout: sink().stream, stderr: sink().stream },
    );
    await writeFile(
      worksheetPath,
      JSON.stringify({
        reviewedByAgent: false,
        candidates: [
          {
            reviewStatus: "pending",
            title: "Paper A",
            mentorIdentityConfidence: 95,
          },
        ],
      }),
    );
    const blocked = sink();
    assert.equal(
      await runMentorCli(
        [
          "workflow",
          "import-papers",
          "--state",
          statePath,
          "--mentor-id",
          "mentor-1",
          "--input",
          worksheetPath,
        ],
        {
          stdout: sink().stream,
          stderr: blocked.stream,
          fetchImpl: async () => {
            throw new Error("must not call");
          },
        },
      ),
      CLI_EXIT_CODES.configuration,
    );
    assert.equal(blocked.json().error.code, "paper_review_incomplete");

    await writeFile(
      worksheetPath,
      JSON.stringify({
        reviewedByAgent: true,
        candidates: [
          {
            reviewStatus: "approved",
            title: "Paper A",
            mentorIdentityConfidence: 95,
          },
          {
            reviewStatus: "rejected",
            title: "Paper B",
            mentorIdentityConfidence: 70,
          },
        ],
      }),
    );
    let submitted;
    const success = sink();
    assert.equal(
      await runMentorCli(
        [
          "workflow",
          "import-papers",
          "--state",
          statePath,
          "--mentor-id",
          "mentor-1",
          "--input",
          worksheetPath,
        ],
        {
          stdout: success.stream,
          stderr: sink().stream,
          fetchImpl: async (_url, init) => {
            submitted = JSON.parse(init.body);
            return Response.json({
              imported: [{ id: "paper-1" }],
              merged: [],
              summary: {
                received: 1,
                imported: 1,
                merged: 0,
                pendingAttribution: 0,
              },
            });
          },
        },
      ),
      CLI_EXIT_CODES.success,
    );
    assert.equal(submitted.papers.length, 1);
    assert.equal(submitted.papers[0].title, "Paper A");
    assert.equal(success.json().data.analysisStarted, false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("workflow pauses once for a field and then selects the 3+3 reading set automatically", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mentorctl-fields-"));
  const statePath = join(directory, "state.json");
  const fieldPlanPath = join(directory, "field-plan.json");
  const candidate = (paperId, role, publicationYear, selectionScore) => ({
    paperId,
    title: `Paper ${paperId}`,
    publicationYear,
    role,
    selectionScore,
    selectionReason:
      "This paper provides representative evidence for the chosen field.",
    impactEvidence: ["Traceable influence or current-direction evidence."],
    sourceUrls: [`https://example.com/${paperId}`],
    citationCount: selectionScore,
    fullTextStatus: "available",
    attributionStatus: "confirmed",
  });
  try {
    await runMentorCli(
      [
        "workflow",
        "init",
        "--state",
        statePath,
        "--institution",
        "浙江大学",
        "--keywords",
        "AI",
      ],
      { stdout: sink().stream, stderr: sink().stream },
    );
    await writeFile(
      fieldPlanPath,
      JSON.stringify({
        schemaVersion: "1",
        mentorId: "mentor-1",
        generatedBy: "codex",
        generatedAt: "2026-07-28T00:00:00.000Z",
        corpusPaperCount: 8,
        fields: [
          {
            id: "multimodal-agents",
            name: "多模态智能体",
            description: "统一多模态状态表征、世界模型与智能体决策研究。",
            papers: [
              candidate("c1", "classic", 2020, 95),
              candidate("c2", "classic", 2021, 90),
              candidate("c3", "classic", 2022, 85),
              candidate("c4", "classic", 2019, 70),
              candidate("r1", "recent", 2026, 95),
              candidate("r2", "recent", 2025, 90),
              candidate("r3", "recent", 2024, 85),
              candidate("r4", "recent", 2025, 70),
            ],
          },
        ],
      }),
    );

    const imported = sink();
    assert.equal(
      await runMentorCli(
        [
          "workflow",
          "import-field-plan",
          "--state",
          statePath,
          "--mentor-id",
          "mentor-1",
          "--input",
          fieldPlanPath,
        ],
        { stdout: imported.stream, stderr: sink().stream },
      ),
      CLI_EXIT_CODES.success,
    );
    assert.equal(
      imported.json().data.fields[0].name,
      "多模态智能体",
    );
    assert.equal(imported.json().data.requiresUserFieldChoice, true);

    const beforeFieldChoice = sink();
    assert.equal(
      await runMentorCli(
        [
          "workflow",
          "import-reading",
          "--state",
          statePath,
          "--paper-id",
          "c1",
          "--parsed",
          join(directory, "missing-parsed.json"),
          "--reading",
          join(directory, "missing-reading.json"),
          "--confirm",
          "IMPORT VERIFIED READING",
        ],
        { stdout: sink().stream, stderr: beforeFieldChoice.stream },
      ),
      CLI_EXIT_CODES.configuration,
    );
    assert.equal(
      beforeFieldChoice.json().error.code,
      "research_field_selection_required",
    );

    const chosen = sink();
    assert.equal(
      await runMentorCli(
        [
          "workflow",
          "choose-field",
          "--state",
          statePath,
          "--mentor-id",
          "mentor-1",
          "--field-id",
          "multimodal-agents",
          "--confirm",
          "CHOOSE RESEARCH FIELD",
        ],
        { stdout: chosen.stream, stderr: sink().stream },
      ),
      CLI_EXIT_CODES.success,
    );
    assert.equal(chosen.json().data.status, "ready");
    assert.equal(chosen.json().data.requiresUserReview, false);
    assert.deepEqual(
      chosen.json().data.selectedPapers.map((paper) => paper.paperId),
      ["c1", "c2", "c3", "r1", "r2", "r3"],
    );

    const blocked = sink();
    assert.equal(
      await runMentorCli(
        [
          "workflow",
          "import-reading",
          "--state",
          statePath,
          "--paper-id",
          "c4",
          "--parsed",
          join(directory, "missing-parsed.json"),
          "--reading",
          join(directory, "missing-reading.json"),
          "--confirm",
          "IMPORT VERIFIED READING",
        ],
        { stdout: sink().stream, stderr: blocked.stream },
      ),
      CLI_EXIT_CODES.usage,
    );
    assert.equal(blocked.json().error.code, "paper_not_in_reading_plan");

    const incomplete = sink();
    assert.equal(
      await runMentorCli(
        [
          "workflow",
          "generate-profile",
          "--state",
          statePath,
          "--mentor-id",
          "mentor-1",
          "--confirm",
          "GENERATE PROFILE",
        ],
        {
          stdout: sink().stream,
          stderr: incomplete.stream,
          fetchImpl: async () => {
            throw new Error("must not call");
          },
        },
      ),
      CLI_EXIT_CODES.configuration,
    );
    assert.equal(
      incomplete.json().error.code,
      "selected_readings_incomplete",
    );
    assert.equal(
      incomplete.json().error.details.missingPaperIds.length,
      6,
    );

    const state = JSON.parse(await readFile(statePath, "utf8"));
    assert.match(state.nextAction, /Do not ask the user to review/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("workflow blocks ambiguous replay until the pending step is reconciled", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mentorctl-reconcile-"));
  const statePath = join(directory, "state.json");
  try {
    await runMentorCli(
      [
        "workflow",
        "init",
        "--state",
        statePath,
        "--institution",
        "浙江大学",
        "--keywords",
        "AI",
      ],
      { stdout: sink().stream, stderr: sink().stream },
    );
    assert.equal(
      await runMentorCli(["workflow", "discover", "--state", statePath], {
        stdout: sink().stream,
        stderr: sink().stream,
        fetchImpl: async () => {
          throw new Error("connection dropped after request");
        },
      }),
      CLI_EXIT_CODES.network,
    );
    let replayCalls = 0;
    const blocked = sink();
    assert.equal(
      await runMentorCli(["workflow", "discover", "--state", statePath], {
        stdout: sink().stream,
        stderr: blocked.stream,
        fetchImpl: async () => {
          replayCalls += 1;
          return Response.json({});
        },
      }),
      CLI_EXIT_CODES.api,
    );
    assert.equal(blocked.json().error.code, "workflow_reconciliation_required");
    assert.equal(replayCalls, 0);

    const reconciled = sink();
    assert.equal(
      await runMentorCli(
        [
          "workflow",
          "reconcile",
          "--state",
          statePath,
          "--confirm",
          "CLEAR PENDING STEP FOR RETRY",
        ],
        { stdout: reconciled.stream, stderr: sink().stream },
      ),
      CLI_EXIT_CODES.success,
    );
    assert.equal(
      reconciled.json().data.clearedPendingStep.step,
      "discovery",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
