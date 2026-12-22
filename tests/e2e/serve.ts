// Starts the server for the end-to-end tests on an empty data folder, with fake AI.
import fs from "node:fs";
import path from "node:path";
import { E2E_DATA, E2E_PORT } from "../../playwright.config.ts";

const data = path.resolve(E2E_DATA);
fs.rmSync(data, { recursive: true, force: true });
fs.mkdirSync(data, { recursive: true });
process.env.LSH_DATA_DIR = data;
process.env.LSH_PORT = String(E2E_PORT);
process.env.LSH_MOCK_AI = "1";
// The config module reads the environment when it is first imported.
await import("../../server/index.ts");
