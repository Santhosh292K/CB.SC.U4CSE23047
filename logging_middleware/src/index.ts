import axios from "axios";
import https from "node:https";

const LOG_URL = "https://20.207.122.201/evaluation-service/logs";

export type Stack = "backend" | "frontend";
export type Level = "debug" | "info" | "warn" | "error" | "fatal";
export type Package =
    | "cache" | "controller" | "cron_job" | "db" | "domain"
    | "handler" | "repository" | "route" | "service"
    | "api" | "component" | "hook" | "page" | "state" | "style"
    | "auth" | "config" | "middleware" | "utils";

export async function Log(stack: Stack, level: Level, pkg: Package, message: string): Promise<void> {
    try {
        const token = process.env.EVAL_ACCESS_TOKEN || process.env.ACCESS_TOKEN || "";
        if (!token) return;

        await axios.post(
            LOG_URL,
            { stack, level, package: pkg, message },
            {
                headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
                httpsAgent: new https.Agent({ rejectUnauthorized: false }),
                timeout: 5000,
            }
        );
    } catch {
        // don't crash the app if logging fails
    }
}
