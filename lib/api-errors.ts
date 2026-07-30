export function databaseError(error: unknown) {
  const message = error instanceof Error ? error.message : "Unexpected database error";

  if (message.includes("D1 binding `DB` is unavailable")) {
    return Response.json(
      { error: "database_unavailable", message },
      { status: 503 },
    );
  }

  if (message.includes("no such table")) {
    return Response.json(
      {
        error: "database_not_migrated",
        message: "数据库迁移尚未应用，请先部署最新版本。",
      },
      { status: 503 },
    );
  }

  if (message.includes("UNIQUE constraint failed")) {
    return Response.json(
      { error: "duplicate_record", message: "记录已经存在。" },
      { status: 409 },
    );
  }

  return Response.json(
    { error: "database_error", message },
    { status: 500 },
  );
}
