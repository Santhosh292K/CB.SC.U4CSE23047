# Stage 1

## API Design

### Common Headers
```http
Authorization: Bearer <token>
Content-Type: application/json
```

### Core Endpoints
- `GET /api/notifications?page=1&limit=10&notification_type=Placement`
- `GET /api/notifications/:id`
- `POST /api/notifications`
- `PATCH /api/notifications/:id/read`
- `PATCH /api/notifications/read-all`
- `GET /api/notifications/unread-count`

### Example Request/Response
```json
// POST /api/notifications
{
  "type": "Placement",
  "message": "Amazon hiring",
  "student_ids": ["s1", "s2"]
}
```

```json
// GET /api/notifications
{
  "notifications": [
    {
      "id": "uuid",
      "type": "Placement",
      "message": "Amazon hiring",
      "is_read": false,
      "created_at": "2026-05-06T12:00:00Z"
    }
  ],
  "total": 120
}
```

### Real-Time
Use WebSocket.  
If socket is disconnected, load notifications from `GET /api/notifications` on next refresh.

---

# Stage 2

## DB Choice + Schema

Use PostgreSQL (easy indexing + reliable at higher volume).

```sql
CREATE TABLE notifications (
  id UUID PRIMARY KEY,
  student_id BIGINT NOT NULL,
  notification_type VARCHAR(20) NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notifications_student_read_created
ON notifications(student_id, is_read, created_at DESC);
```

## Scale Problems + Fix
- Problem: query slowdown at high row count  
  Fix: proper composite index + pagination
- Problem: huge write spike during bulk notify  
  Fix: queue + batch insert
- Problem: table grows too large  
  Fix: archive old rows (e.g., older than 6 months)

## Sample Queries
```sql
SELECT id, notification_type, message, is_read, created_at
FROM notifications
WHERE student_id = $1
ORDER BY created_at DESC
LIMIT $2 OFFSET $3;

UPDATE notifications SET is_read = TRUE
WHERE id = $1 AND student_id = $2;

SELECT COUNT(*) FROM notifications
WHERE student_id = $1 AND is_read = FALSE;
```

---

# Stage 3

Original query:
```sql
SELECT * FROM notifications
WHERE studentID = 1042 AND isRead = false
ORDER BY createdAt ASC;
```

## Answer
- It is functionally valid, but not ideal.
- Slow reason: no good index + `SELECT *` + may return too many rows.
- Better:
```sql
CREATE INDEX idx_student_unread_created
ON notifications(student_id, is_read, created_at DESC);

SELECT id, notification_type, message, created_at
FROM notifications
WHERE student_id = 1042 AND is_read = FALSE
ORDER BY created_at DESC
LIMIT 20;
```
- Cost after index: near `O(log N + K)` for one student (`K` returned rows).
- Index every column? No. It increases storage and slows inserts/updates.

Placement in last 7 days:
```sql
SELECT DISTINCT student_id
FROM notifications
WHERE notification_type = 'Placement'
  AND created_at >= NOW() - INTERVAL '7 days';
```

---

# Stage 4

## DB Overload on Every Page Load

Suggested improvements:
1. Redis cache (`notifications:{student_id}` with short TTL)  
2. Pagination + `limit` (default 10)  
3. Send only delta/new notifications using timestamp  
4. WebSocket for live updates (avoid frequent polling)

Tradeoff:
- Cache reduces DB load but adds cache invalidation logic.
- WebSocket improves UX but adds connection management complexity.

---

# Stage 5

## Problems in Given Pseudocode
- Fully sequential, too slow for 50k users
- Email failure breaks flow
- No retry / dead-letter handling
- DB write and email tightly coupled

## Better Approach
- Save notification records first
- Queue email jobs async
- Push app notification async
- Retry failed emails with backoff

```text
notify_all(student_ids, message):
  notification_id = db.create_notification(message)
  db.bulk_insert_student_notifications(student_ids, notification_id)
  push_service.broadcast(student_ids, message)
  queue.enqueue_email_jobs(student_ids, notification_id, message)
```

DB save and email should not be a single blocking transaction because email is external and unreliable.

---

# Stage 6

## Priority Inbox (Top 10)

Priority logic used:
- Type weight: Placement=3, Result=2, Event=1
- Recency score from timestamp
- Final score = weighted type + weighted recency
- Sort by score desc and return top 10

Code file: `notification_app_be/priority_inbox.ts`  
Screenshots: `screenshots/`

---

# Stage 7

## Frontend (React + Material UI)

Implemented:
- All notifications page with pagination + type filter
- Priority inbox page with top N + type filter
- Viewed/unviewed state handled on frontend
- Responsive layout for desktop/mobile

Run:
```bash
cd notification_app_fe
npm install
npm run dev
```

App URL: `http://localhost:3000`
