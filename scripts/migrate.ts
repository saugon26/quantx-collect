import { migrateAndClose } from "../src/db/client";
import { loadEnvFiles } from "./load-env";

async function main() {
  loadEnvFiles();
  await migrateAndClose();
  console.log("Migrations applied.");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
