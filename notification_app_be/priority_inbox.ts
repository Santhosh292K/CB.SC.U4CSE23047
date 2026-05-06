import axios from "axios";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { Log } from "logging-middleware";

const API_URL = "https://20.207.122.201/evaluation-service/notifications";
const token = process.env.EVAL_ACCESS_TOKEN || process.env.ACCESS_TOKEN || "";

type NotifType = "Placement" | "Result" | "Event";

interface Notification {
    ID: string;
    Type: NotifType;
    Message: string;
    Timestamp: string;
}

const TYPE_WEIGHT: Record<NotifType, number> = {
    Placement: 3,
    Result: 2,
    Event: 1,
};

function getScore(n: Notification, oldest: number, newest: number): number {
    const ts = new Date(n.Timestamp).getTime();
    const recency = newest === oldest ? 1 : (ts - oldest) / (newest - oldest);
    const weight = TYPE_WEIGHT[n.Type] ?? 1;
    return (weight / 3) * 60 + recency * 40;
}

// Min-heap to track top N efficiently
class MinHeap {
    private data: { n: Notification; score: number }[] = [];
    constructor(private max: number) { }

    private swap(a: number, b: number) {
        [this.data[a], this.data[b]] = [this.data[b], this.data[a]];
    }
    private up(i: number) {
        while (i > 0) {
            const p = Math.floor((i - 1) / 2);
            if (this.data[p].score <= this.data[i].score) break;
            this.swap(i, p); i = p;
        }
    }
    private down(i: number) {
        const n = this.data.length;
        while (true) {
            let s = i, l = 2 * i + 1, r = 2 * i + 2;
            if (l < n && this.data[l].score < this.data[s].score) s = l;
            if (r < n && this.data[r].score < this.data[s].score) s = r;
            if (s === i) break;
            this.swap(i, s); i = s;
        }
    }

    push(n: Notification, score: number) {
        if (this.data.length < this.max) {
            this.data.push({ n, score });
            this.up(this.data.length - 1);
        } else if (score > this.data[0].score) {
            this.data[0] = { n, score };
            this.down(0);
        }
    }

    result() {
        return [...this.data].sort((a, b) => b.score - a.score);
    }
}

function formatTop(items: { n: Notification; score: number }[]) {
    const lines: string[] = [];
    lines.push("=== TOP 10 PRIORITY NOTIFICATIONS ===");
    lines.push("");
    lines.push("Rank | Score  | Type      | Timestamp            | Message");
    lines.push("-----|--------|-----------|----------------------|------------------------");
    items.forEach(({ n, score }, i) => {
        const msg = n.Message.length > 45 ? n.Message.slice(0, 42) + "..." : n.Message;
        lines.push(
            `${String(i + 1).padStart(4)} | ${score.toFixed(1).padStart(6)} | ${n.Type.padEnd(9)} | ${n.Timestamp} | ${msg}`
        );
    });
    lines.push("");
    lines.push("Score formula: (type_weight/3 × 60) + (recency × 40)");
    lines.push("Placement=3, Result=2, Event=1");
    return lines.join("\n");
}

async function main() {
    await Log("backend", "info", "service", "Stage 6: starting priority inbox; fetching notifications from API");
    if (!token) {
        await Log("backend", "error", "config", "Missing EVAL_ACCESS_TOKEN/ACCESS_TOKEN env var");
        throw new Error("Missing access token in env (EVAL_ACCESS_TOKEN/ACCESS_TOKEN)");
    }

    const res = await axios.get<{ notifications: Notification[] }>(API_URL, {
        headers: { Authorization: `Bearer ${token}` },
    });

    const notifications = res.data.notifications;
    await Log("backend", "info", "service", `Fetched ${notifications.length} notifications; computing top 10`);

    const timestamps = notifications.map(n => new Date(n.Timestamp).getTime());
    const oldest = Math.min(...timestamps);
    const newest = Math.max(...timestamps);

    const heap = new MinHeap(10);
    for (const n of notifications) {
        heap.push(n, getScore(n, oldest, newest));
    }

    const top10 = heap.result();
    const output = formatTop(top10);

    // Script is run from `notification_app_be/` (see package.json), so cwd is stable.
    const outPath = path.resolve(process.cwd(), "..", "screenshots", "stage6_top10.txt");
    await writeFile(outPath, output, "utf8");
    await Log("backend", "info", "service", `Stage 6: wrote top 10 output to ${outPath}`);
}

main().catch(async (err) => {
    await Log("backend", "error", "service", `Stage 6: priority_inbox failed: ${err?.message || String(err)}`);
    process.exit(1);
});
