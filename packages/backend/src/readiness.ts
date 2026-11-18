type Dependency = "database" | "storage" | "worker";
type Probes = Record<Dependency, () => Promise<boolean>>;

async function bounded(probe: () => Promise<boolean>, timeout: number) {
  let timer: NodeJS.Timeout | undefined;
  try {
    const available = await Promise.race([
      Promise.resolve().then(probe),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeout);
      }),
    ]);
    return available ? "ready" : "unavailable";
  } catch {
    return "unavailable";
  } finally {
    clearTimeout(timer);
  }
}

export async function evaluateReadiness(probes: Probes, timeout = 2000) {
  const [database, storage, worker] = await Promise.all([
    bounded(probes.database, timeout),
    bounded(probes.storage, timeout),
    bounded(probes.worker, timeout),
  ]);
  return {
    ready: [database, storage, worker].every((status) => status === "ready"),
    checks: { database, storage, worker },
  };
}
