import { SprintOrchestrator } from "../agent/orchestrator.js";

async function run() {
  console.log("==================================================");
  console.log("   JobSearch Automated Sprint - Vulkan GPU AI     ");
  console.log("==================================================");

  const orchestrator = new SprintOrchestrator();
  await orchestrator.startSprint({
    maxJobs: 10,
  });

  // Keep alive until sprint completes
  const interval = setInterval(() => {
    const progress = orchestrator.getProgress();
    if (progress.status === "completed" || progress.status === "error") {
      clearInterval(interval);
      console.log(`\nSprint finished with status: ${progress.status}`);
      process.exit(progress.status === "completed" ? 0 : 1);
    }
  }, 2000);
}

run().catch((err) => {
  console.error("Sprint failed to initialize:", err);
  process.exit(1);
});

