# Stage 1

## REST API Design – Campus Notification Platform

The notification platform needs to support fetching, creating, marking as read, and deleting notifications. Below are the endpoints with request/response structure.

### Common Headers

```
Authorization: Bearer <token>
Content-Type: application/json
```

### Endpoints

#### GET /api/notifications
Fetch all notifications for the logged-in student.

Query params: `page`, `limit`, `notification_type`, `is_read`

Response:
```json
{
  "notifications": [
    {
      "id": "d146095a-0d86-4a34-9e69-3900a14576bc",
      "type": "Placement",
      "message": "CSX Corporation is hiring",
      "is_read": false,
      "created_at": "2026-04-22T17:51:18Z"
    }
  ],
  "total": 50,
  "page": 1
}
```

#### GET /api/notifications/:id
Get a single notification.

Response: same as above (single object), 404 if not found.

#### POST /api/notifications
Create/send a notification (admin only).

Request:
```json
{
  "type": "Placement",
  "message": "Amazon is visiting campus on May 15",
  "student_ids": ["uuid1", "uuid2"]
}
```
Response: `201 Created` with the new notification id.

#### PATCH /api/notifications/:id/read
Mark a notification as read.

Response: `{ "id": "...", "is_read": true }`

#### PATCH /api/notifications/read-all
Mark all notifications as read.

Response: `{ "updated": 42 }`

#### DELETE /api/notifications/:id
Delete a notification.

Response: `{ "message": "deleted" }`

#### GET /api/notifications/unread-count
Response: `{ "unread_count": 5 }`

#### GET /api/notifications/priority?n=10
Returns top n priority notifications.

---

### Real-Time Notifications

I'd use **WebSockets** for real-time delivery. When a new notification is created, the server pushes it to all connected students via WebSocket instead of waiting for them to refresh the page.

Basic flow:
1. Student connects via `ws://localhost:4000` on page load.
2. Server stores the socket connection mapped to student_id.
3. When admin triggers a notification, the server pushes it directly to all connected sockets.
4. If the student is offline, they get it on next page load from the DB.

For a simpler fallback: **polling every 30 seconds** also works and is easier to implement.

---

# Stage 2

## Database Design

I'd use **SQLite** for this since it's simple to set up, file-based (no server needed), supports SQL, and works well for a campus-scale app. If the app were deployed on multiple servers we'd switch to PostgreSQL, but for this scope SQLite is fine.

### Schema

```sql
CREATE TABLE notifications (
  id            TEXT PRIMARY KEY,
  student_id    TEXT NOT NULL,
  type          TEXT NOT NULL CHECK(type IN ('Placement', 'Event', 'Result')),
  message       TEXT NOT NULL,
  is_read       INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_student ON notifications(student_id);
CREATE INDEX idx_student_unread ON notifications(student_id, is_read);
```

A single table is enough here. Each row is one notification for one student. If we were doing bulk sends, we'd separate it into `notifications` (master) and `student_notifications` (fan-out), but for simplicity this works.

### Scalability Issues

- At 5M rows, full table scans get slow → fix with indexes
- Inserting 50,000 rows at once can lock the DB → use batch inserts or a queue
- Storing all notifications forever bloats the DB → archive old read notifications

### Queries based on Stage 1 APIs

```sql
-- Get notifications for a student (paginated)
SELECT * FROM notifications
WHERE student_id = ? ORDER BY created_at DESC
LIMIT ? OFFSET ?;

-- Mark as read
UPDATE notifications SET is_read = 1 WHERE id = ? AND student_id = ?;

-- Unread count
SELECT COUNT(*) FROM notifications WHERE student_id = ? AND is_read = 0;

-- Delete
DELETE FROM notifications WHERE id = ? AND student_id = ?;
```

---

# Stage 3

## Query Analysis

### Original Query

```sql
SELECT * FROM notifications
WHERE student_id = 1042 AND is_read = false
ORDER BY created_at ASC;
```

### Is it accurate?

Mostly yes, but there's a small issue: `ORDER BY createdAt ASC` shows oldest notifications first, which doesn't make sense for an inbox. Should be `DESC` to show newest first. Also `SELECT *` is a bad habit – should select only needed columns.

### Why is it slow?

At 5M rows there's no index on `studentID` or `isRead`, so the DB has to scan the whole table row by row. Sorting after the scan adds more time. No `LIMIT` means it fetches every unread notification even if there are hundreds.

### What to change

```sql
-- Add composite index
CREATE INDEX idx_student_unread_created ON notifications(student_id, is_read, created_at DESC);

-- Better query
SELECT id, type, message, created_at FROM notifications
WHERE student_id = 1042 AND is_read = false
ORDER BY created_at DESC
LIMIT 20 OFFSET 0;
```

This makes the DB go directly to student 1042's unread notifications using the index instead of scanning everything.

### "Index every column" advice

Bad idea. Every index slows down INSERT, UPDATE and DELETE because the DB has to update all indexes too. Storage also increases. Only index columns you actually filter or sort by.

### Query: Placement notifications in last 7 days

```sql
SELECT DISTINCT student_id
FROM notifications
WHERE type = 'Placement'
  AND created_at >= datetime('now', '-7 days');
```

---

# Stage 4

## Caching to Reduce DB Load

The problem is every page load hits the DB even though notifications haven't changed for most students.

**Solution: Cache notifications in memory (or Redis)**

- First time a student's notifications are fetched, store the result in a cache with a 60-second TTL.
- Next page load within 60 seconds → return cached result, no DB query.
- When a new notification arrives → clear that student's cache so they see fresh data.

**Tradeoffs:**

| Strategy | Pro | Con |
|---|---|---|
| In-memory cache (simple object) | Zero extra setup | Lost on server restart, doesn't scale across multiple servers |
| Redis | Survives restarts, works across servers | Extra setup/cost |
| Just adding indexes + LIMIT | No extra infra | Still hits DB every request |
| Polling with longer intervals | Simple | Notifications feel delayed |

For a small campus app, a simple in-memory cache or even just adding proper indexes + pagination is enough. Redis makes sense if the app ever scales to multiple backend instances.

---

# Stage 5

## Bulk Notification Reliability

### Problems with the original pseudocode

```
function notify_all(student_ids, message):
    for student_id in student_ids:
        send_email(student_id, message)
        save_to_db(student_id, message)
        push_to_app(student_id, message)
```

1. **It's serial** – 50,000 students one by one takes way too long
2. **No error handling** – if email fails for student 200, everyone after them also fails
3. **No retries** – failed emails are just lost
4. **DB + email are coupled** – a slow email API blocks the DB insert for everyone

### The 200 failed emails

If `send_email` failed for 200 students halfway through, those students never got the email. The fix is to log which students failed and re-run just for them. But with the current code we don't even know who failed.

### Should DB and email happen together?

No. DB save should happen first as a record that the notification exists. Email is a separate, async step. If email fails, we can retry it – but the notification is already in the DB so the student can see it in-app.

### Revised Pseudocode

```
function notify_all(student_ids, message):
    # Step 1: Save master notification
    notification_id = db.insert_notification(message)

    # Step 2: Batch insert all student records at once
    db.bulk_insert_student_notifications(student_ids, notification_id)

    # Step 3: Push real-time event (non-blocking)
    websocket.broadcast_to_all(student_ids, message)

    # Step 4: Queue emails for async processing
    for batch in chunks(student_ids, 500):
        email_queue.enqueue(batch, message)

    Log("backend", "info", "service", "Queued notifications for " + len(student_ids) + " students")


# Email worker runs in background with retries
function email_worker(job):
    for student_id in job.student_ids:
        try:
            send_email(student_id, job.message)
            Log("backend", "info", "service", "Email sent to " + student_id)
        catch error:
            if job.attempt < 3:
                email_queue.retry(job, delay=exponential_backoff)
            else:
                Log("backend", "error", "service", "Email permanently failed for " + student_id)
                db.mark_email_failed(student_id, job.notification_id)
```

---

# Stage 6

## Priority Inbox

### Approach

Priority score = `(type_weight * 0.6) + (recency_ratio * 0.4)` scaled to 0–100.

- Placement = 3, Result = 2, Event = 1 (type weight)
- Recency = how recent the notification is relative to the oldest one in the set

To efficiently maintain top 10 as new notifications arrive, I use a **min-heap of size 10**. When a new notification comes in, if its score is higher than the minimum in the heap, it replaces it. This is O(log 10) = O(1) effectively.

See code: [`notification_app_be/priority_inbox.ts`](./notification_app_be/priority_inbox.ts)

Run with:
```bash
cd notification_app_be
export EVAL_ACCESS_TOKEN="<your_access_token>"
npm install
npm run priority
```

Screenshots: [`screenshots/`](./screenshots/)

---

# Stage 7

## Frontend – React App

React app built with Vite, styled with Material UI.

- **All Notifications page**: paginated list, filter by type, unread badge
- **Priority Inbox page**: top N (configurable), filter by type

See: [`notification_app_fe/`](./notification_app_fe/)

Run with:
```bash
cd notification_app_fe && npm install && npm run dev
```

App runs on `http://localhost:3000`.
