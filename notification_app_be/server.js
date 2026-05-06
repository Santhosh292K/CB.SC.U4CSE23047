const express = require('express')
const cors = require('cors')
const https = require('https')
const { Log } = require('logging-middleware')
const path = require('path')

// Load repo-root .env so TOKEN is available without manual export
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') })

const app = express()
app.use(cors())
app.use(express.json())

const TOKEN = process.env.EVAL_ACCESS_TOKEN || process.env.ACCESS_TOKEN || ''

const MOCK = [
    { ID: "1", Type: "Placement", Message: "Amazon is visiting campus – register by 5 PM today", Timestamp: "2026-05-06 08:30:00" },
    { ID: "2", Type: "Placement", Message: "Google SWE hiring – apply before May 10", Timestamp: "2026-05-06 07:00:00" },
    { ID: "3", Type: "Result", Message: "Mid-semester results are published on the portal", Timestamp: "2026-05-05 20:00:00" },
    
]

function fetchFromAPI(path) {
    return new Promise((resolve, reject) => {
        const agent = new https.Agent({ rejectUnauthorized: false })
        const req = https.get({
            hostname: '20.207.122.201', port: 443, path,
            agent,
            headers: TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}
        }, res => {
            let d = ''
            res.on('data', c => d += c)
            res.on('end', () => {
                try { resolve({ status: res.statusCode, data: JSON.parse(d) }) }
                catch { resolve({ status: res.statusCode, data: {} }) }
            })
        })
        req.on('error', reject)
        req.setTimeout(8000, () => { req.destroy(); reject(new Error('timeout')) })
    })
}

app.get('/api/notifications', async (req, res) => {
    try {
        const { page = 1, limit = 10, notification_type } = req.query

        // Evaluation API constraints: limit must be between 5 and 10.
        const pageNum = Math.max(1, parseInt(String(page), 10) || 1)
        const rawLimit = parseInt(String(limit), 10)
        const limitNum = Math.min(10, Math.max(5, Number.isFinite(rawLimit) ? rawLimit : 10))

        await Log("backend", "info", "handler", `GET /api/notifications page=${pageNum} limit=${limitNum} type=${notification_type || "all"}`)

        if (!TOKEN) {
            await Log("backend", "error", "config", "Missing EVAL_ACCESS_TOKEN/ACCESS_TOKEN in backend environment")
            return res.status(500).json({
                error: "missing_access_token",
                message: "Backend is missing EVAL_ACCESS_TOKEN (or ACCESS_TOKEN). Export it before starting the server."
            })
        }

        const qs = new URLSearchParams()
        qs.set('page', String(pageNum))
        qs.set('limit', String(limitNum))
        if (notification_type) qs.set('notification_type', notification_type)
        const query = qs.toString() ? '?' + qs.toString() : ''
        const result = await fetchFromAPI('/evaluation-service/notifications' + query)
        if (result.status === 200 && result.data.notifications) {
            await Log("backend", "info", "service", `Fetched ${result.data.notifications.length} notifications from evaluation API`)
            return res.json(result.data)
        }
        if (result.status === 401 || result.status === 403) {
            await Log("backend", "error", "auth", `Evaluation API auth failed (status ${result.status})`)
            return res.status(502).json({
                error: "evaluation_api_auth_failed",
                message: "Evaluation API rejected the token (401/403). Update EVAL_ACCESS_TOKEN in .env.",
            })
        }
        throw new Error('API returned ' + result.status)
    } catch (err) {
        const reason = err?.message || String(err)
        await Log("backend", "error", "service", `Evaluation API fetch failed: ${reason}`)

        // For debugging only: allow explicit mock mode.
        if (process.env.USE_MOCK === '1') {
            await Log("backend", "warn", "config", "USE_MOCK=1 enabled; returning mock notifications")
            // apply filter
            let items = MOCK
            if (req.query.notification_type) {
                items = items.filter(n => n.Type === req.query.notification_type)
            }
            // apply pagination
            const p = parseInt(req.query.page) || 1
            const l = parseInt(req.query.limit) || 20
            const start = (p - 1) * l
            const paged = items.slice(start, start + l)
            return res.json({ notifications: paged, total: items.length })
        }

        return res.status(502).json({
            error: "evaluation_api_unavailable",
            message: "Failed to fetch notifications from evaluation API (API-only mode; mock disabled).",
            detail: reason
        })
    }
})

app.post('/api/logs', (req, res) => {
    const { level, package: pkg, message } = req.body || {}
    Log("frontend", level || "info", pkg || "api", String(message || "")).then(() => {
        res.json({ message: 'log created successfully' })
    }).catch(() => {
        res.json({ message: 'log created successfully' })
    })
})

app.listen(4000, async () => {
    await Log("backend", "info", "route", "Backend running on http://localhost:4000")
})
