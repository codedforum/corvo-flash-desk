import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}
// pm2 can keep a stale copy of RATE_LIMIT_PER_MIN. The value in .env is the one we want.
if (fs.existsSync(envPath)) {
  const line = fs.readFileSync(envPath, "utf8").split(/\r?\n/).find((l) => l.startsWith("RATE_LIMIT_PER_MIN="));
  if (line) {
    const value = line.slice("RATE_LIMIT_PER_MIN=".length).trim();
    if (/^\d+$/.test(value)) process.env.RATE_LIMIT_PER_MIN = value;
  }
}

const command = process.argv[2];
if (!command || !["dev", "build", "start"].includes(command)) {
  console.error("Usage: node scripts/run-next.mjs <dev|build|start>");
  process.exit(1);
}

const args = [command];

if (command === "dev" || command === "start") {
  const portRaw = process.env.PORT;
  if (!portRaw || !/^\d+$/.test(portRaw)) {
    console.error("Missing or invalid PORT in environment/.env");
    process.exit(1);
  }
  if (command === "dev") {
    args.push("--turbopack");
  }
  args.push("-p", portRaw);
}

const nextBin = path.resolve(
  process.cwd(),
  "node_modules",
  ".bin",
  process.platform === "win32" ? "next.cmd" : "next"
);

const child = spawn(nextBin, args, {
  stdio: "inherit",
  env: process.env,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
