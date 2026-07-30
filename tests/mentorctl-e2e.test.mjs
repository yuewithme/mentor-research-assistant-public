import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

function readBody(request) {
  return new Promise((resolveBody, reject) => {
    let value = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      value += chunk;
    });
    request.on("end", () => resolveBody(value ? JSON.parse(value) : {}));
    request.on("error", reject);
  });
}

function send(response, value, status = 200) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
}

function runCli(baseUrl, args) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(
      process.execPath,
      [
        "--experimental-strip-types",
        resolve("cli/mentorctl.ts"),
        "--base-url",
        baseUrl,
        ...args,
      ],
      { cwd: process.cwd(), windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolveRun({
        code,
        stdout,
        stderr,
        json: stdout ? JSON.parse(stdout) : null,
      });
    });
  });
}

test("mentorctl completes a resumable no-send workflow through draft review", async () => {
  const requests = [];
  const server = createServer(async (request, response) => {
    const body = await readBody(request);
    requests.push({ method: request.method, url: request.url, body });
    if (request.url === "/api/discovery") {
      return send(response, {
        search: {
          id: "search-1",
          status: "completed",
          resultCount: 1,
          sourcesQueried: ["crossref"],
          sourceErrors: [],
        },
        candidates: [{ id: "candidate-1" }],
      });
    }
    if (request.url === "/api/discovery/candidates/review") {
      return send(response, {
        confirmed: 1,
        rejected: 0,
        mentors: [{ id: "mentor-1", name: "Wei Zhang" }],
        analysisStarted: false,
      });
    }
    if (request.url === "/api/mentors/mentor-1/papers/collect") {
      return send(response, {
        mentor: {
          id: "mentor-1",
          name: "Wei Zhang",
          institution: "Zhejiang University",
        },
        candidates: [
          {
            title: "Grounded AI",
            abstract: "Abstract",
            doi: "10.1/example",
            publicationYear: 2025,
            venue: "AI Journal",
            authors: ["Wei Zhang"],
            mentorAuthorPosition: 1,
            mentorIdentityConfidence: 95,
            versionType: "journal",
            sourceUrl: "https://doi.org/10.1/example",
            fullTextStatus: "available",
          },
        ],
        coverage: { uniquePapers: 1 },
        requiresReview: true,
        imported: 0,
        analysisStarted: false,
      });
    }
    if (request.url === "/api/mentors/mentor-1/papers") {
      return send(
        response,
        {
          imported: [{ id: "paper-1" }],
          merged: [],
          summary: {
            received: 1,
            imported: 1,
            merged: 0,
            pendingAttribution: 0,
          },
        },
        201,
      );
    }
    if (request.url === "/api/papers/paper-1/reading") {
      return send(
        response,
        {
          readingId: "reading-1",
          paperId: "paper-1",
          sourceSha256: "a".repeat(64),
          evidenceCount: 3,
          downstreamStarted: false,
          requiresHumanReview: true,
        },
        201,
      );
    }
    if (request.url === "/api/mentors/mentor-1/profile") {
      return send(
        response,
        { profileId: "profile-1", completedPaperCount: 2, themeCount: 1 },
        201,
      );
    }
    if (request.url === "/api/mentors/mentor-1/questions") {
      return send(
        response,
        {
          questions: [{ id: "question-1" }],
          summary: {
            total: 1,
            firstEmailEligible: 1,
            selectedQuestionId: "question-1",
            answered: 0,
          },
        },
        201,
      );
    }
    if (request.url === "/api/mentors/mentor-1/draft") {
      return send(
        response,
        { draft: { id: "draft-1", reviewStatus: "pending" } },
        201,
      );
    }
    return send(response, { error: "unexpected_route" }, 404);
  });
  await new Promise((resolveListen) =>
    server.listen(0, "127.0.0.1", resolveListen),
  );
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const directory = await mkdtemp(join(tmpdir(), "mentorctl-e2e-"));
  const state = join(directory, "state.json");
  const review = join(directory, "review.json");
  const parsed = join(directory, "parsed.json");
  const reading = join(directory, "reading.json");
  try {
    const commands = [
      [
        "workflow",
        "init",
        "--state",
        state,
        "--institution",
        "浙江大学",
        "--keywords",
        "AI",
      ],
      ["workflow", "discover", "--state", state],
      ["workflow", "discover", "--state", state],
      [
        "workflow",
        "review-candidates",
        "--state",
        state,
        "--ids",
        "candidate-1",
        "--action",
        "confirm",
      ],
      [
        "workflow",
        "collect-papers",
        "--state",
        state,
        "--mentor-id",
        "mentor-1",
        "--output",
        review,
      ],
    ];
    for (const command of commands) {
      const result = await runCli(baseUrl, command);
      assert.equal(result.code, 0, result.stderr);
      assert.equal(result.json.ok, true);
    }
    assert.equal(
      requests.filter((request) => request.url === "/api/discovery").length,
      1,
    );

    const worksheet = JSON.parse(await readFile(review, "utf8"));
    worksheet.reviewedByAgent = true;
    worksheet.candidates[0].reviewStatus = "approved";
    await writeFile(review, JSON.stringify(worksheet));
    await writeFile(parsed, JSON.stringify({ schemaVersion: "1" }));
    await writeFile(
      reading,
      JSON.stringify({ sourceSha256: "a".repeat(64) }),
    );

    const remainingCommands = [
      [
        "workflow",
        "import-papers",
        "--state",
        state,
        "--mentor-id",
        "mentor-1",
        "--input",
        review,
      ],
      [
        "workflow",
        "import-reading",
        "--state",
        state,
        "--paper-id",
        "paper-1",
        "--parsed",
        parsed,
        "--reading",
        reading,
        "--confirm",
        "IMPORT VERIFIED READING",
      ],
      [
        "workflow",
        "generate-profile",
        "--state",
        state,
        "--mentor-id",
        "mentor-1",
        "--confirm",
        "GENERATE PROFILE",
      ],
      [
        "workflow",
        "generate-questions",
        "--state",
        state,
        "--mentor-id",
        "mentor-1",
        "--confirm",
        "GENERATE QUESTIONS",
      ],
      [
        "workflow",
        "generate-draft",
        "--state",
        state,
        "--mentor-id",
        "mentor-1",
        "--confirm",
        "GENERATE DRAFT",
      ],
    ];
    let finalResult;
    for (const command of remainingCommands) {
      finalResult = await runCli(baseUrl, command);
      assert.equal(finalResult.code, 0, finalResult.stderr);
      assert.equal(finalResult.json.ok, true);
    }
    assert.equal(finalResult.json.data.emailSent, false);
    const savedState = JSON.parse(await readFile(state, "utf8"));
    assert.equal(savedState.status, "complete");
    assert.match(savedState.nextAction, /Sending remains manual/);
    assert.equal(
      requests.some((request) => /send|smtp|mail/i.test(request.url)),
      false,
    );
  } finally {
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
