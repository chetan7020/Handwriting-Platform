export async function processJob(name: string, data: unknown) {
  if (data === null || typeof data !== "object" || Array.isArray(data))
    throw new Error("Invalid job payload");
  if (name !== "health")
    throw new Error(
      `Unsupported job type: ${name}; rendering starts in M1 and orchestration in M4`,
    );
  return { status: "ok", service: "worker", milestone: "M0" };
}
