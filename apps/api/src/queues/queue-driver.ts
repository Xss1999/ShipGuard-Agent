export function shouldUseInMemoryQueues(): boolean {
  return (
    process.env.NODE_ENV === "test" ||
    process.env.SHIPGUARD_QUEUE_DRIVER === "memory"
  );
}
