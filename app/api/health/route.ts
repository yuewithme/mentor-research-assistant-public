export async function GET() {
  return Response.json({
    status: "ok",
    service: "mentor-research-assistant",
    emailSendingEnabled: false,
  });
}
