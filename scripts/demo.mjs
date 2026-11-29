import { spawn } from "node:child_process";

const demoEnv = {
  ...process.env,
  DEMO_MODE: "true",
  PORT: process.env.PORT || "3000",
  NODE_ENV: process.env.NODE_ENV || "development",
  FLOWPIN_ENCRYPTION_KEY:
    process.env.FLOWPIN_ENCRYPTION_KEY ||
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  CORS_ORIGIN: process.env.CORS_ORIGIN || "http://localhost:5173",
};

const isWindows = process.platform === "win32";
const npmCmd = isWindows ? "npm.cmd" : "npm";
const nodeCmd = process.execPath;

console.log("Starting FlowPin in DEMO_MODE=true (no external secrets required)...");
console.log("Backend: http://localhost:" + demoEnv.PORT);
console.log("Frontend: http://localhost:5173");

const backend = spawn(nodeCmd, ["--import", "tsx", "src/server.ts"], {
  env: demoEnv,
  stdio: "inherit",
});

const frontend = spawn(npmCmd, ["--prefix", "frontend", "run", "dev"], {
  env: demoEnv,
  stdio: "inherit",
  shell: isWindows,
});

function shutdown(signal) {
  backend.kill(signal);
  frontend.kill(signal);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

backend.on("exit", (code) => {
  frontend.kill();
  process.exit(code ?? 0);
});

frontend.on("exit", (code) => {
  backend.kill();
  process.exit(code ?? 0);
});
