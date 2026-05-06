import { useState, useEffect, useCallback } from 'react'
import axios from 'axios'
import {
    Box, Typography, Paper, Chip, Select, MenuItem, FormControl,
    InputLabel, Pagination, CircularProgress, Alert, Stack, Button
} from '@mui/material'
import CheckCircleIcon from '@mui/icons-material/CheckCircle'
import { BASE_URL, authHeader } from '../config'
import { log } from '../logger'

const TYPE_COLOR = { Placement: 'success', Event: 'info', Result: 'warning' }
const LIMIT = 10

export default function AllNotifications() {
    const [notifications, setNotifications] = useState([])
    const [page, setPage] = useState(1)
    const [totalPages, setTotalPages] = useState(1)
    const [type, setType] = useState('')
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [readIds, setReadIds] = useState(() => {
        try { return new Set(JSON.parse(localStorage.getItem('readIds') || '[]')) } catch { return new Set() }
    })

    const fetchNotifications = useCallback(async () => {
        setLoading(true)
        setError('')
        try {
            await log('info', 'page', `Fetch notifications page=${page} type=${type || 'all'}`)
            const params = type ? { page, limit: LIMIT, notification_type: type } : { page, limit: LIMIT }
            const { data } = await axios.get(`${BASE_URL}/notifications`, { headers: authHeader(), params })
            const items = data.notifications || []
            setNotifications(items)
            setTotalPages(Math.max(1, Math.ceil((data.total || items.length) / LIMIT)))
        } catch (err) {
            const msg = err.response?.data?.message || err.message
            setError('Failed to load notifications: ' + msg)
            await log('error', 'api', 'AllNotifications fetch failed: ' + msg)
        } finally {
            setLoading(false)
        }
    }, [page, type])

    useEffect(() => { fetchNotifications() }, [fetchNotifications])

    const saveRead = (next) => {
        setReadIds(next)
        localStorage.setItem('readIds', JSON.stringify([...next]))
    }
    const markRead = (id) => {
        const next = new Set(readIds)
        next.add(id)
        saveRead(next)
        log('info', 'component', `Marked read ${id}`)
    }
    const markAllRead = () => {
        const next = new Set(readIds)
        notifications.forEach(n => next.add(n.ID))
        saveRead(next)
        log('info', 'component', 'Marked all visible read')
    }
    const unreadCount = notifications.filter(n => !readIds.has(n.ID)).length

    return (
        <Box>
            <Stack direction="row" justifyContent="space-between" alignItems="center" mb={2}>
                <Box>
                    <Typography variant="h5">All Notifications</Typography>
                    <Typography variant="body2" color="text.secondary">{unreadCount} unread</Typography>
                </Box>
                <Stack direction="row" spacing={1.5}>
                    <FormControl size="small" sx={{ minWidth: 130 }}>
                        <InputLabel>Type</InputLabel>
                        <Select value={type} label="Type" onChange={(e) => { setType(e.target.value); setPage(1) }}>
                            <MenuItem value="">All</MenuItem><MenuItem value="Placement">Placement</MenuItem><MenuItem value="Result">Result</MenuItem><MenuItem value="Event">Event</MenuItem>
                        </Select>
                    </FormControl>
                    <Button size="small" variant="outlined" onClick={markAllRead} startIcon={<CheckCircleIcon />}>Mark all read</Button>
                </Stack>
            </Stack>

            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            {loading && <Box textAlign="center" py={6}><CircularProgress /></Box>}
            {!loading && notifications.length === 0 && <Alert severity="info">No notifications found.</Alert>}

            {!loading && notifications.length > 0 && (
                <Stack spacing={1}>
                    {notifications.map((n) => {
                        const isRead = readIds.has(n.ID)
                        return (
                            <Paper key={n.ID} variant="outlined" sx={{ p: 1.2, borderLeft: isRead ? '3px solid #d0d0d0' : '3px solid #1976d2', cursor: 'pointer' }} onClick={() => markRead(n.ID)}>
                                <Stack direction="row" alignItems="center" spacing={1} mb={0.5}>
                                    {!isRead && <Chip label="New" size="small" color="primary" variant="outlined" />}
                                    <Chip label={n.Type} size="small" color={TYPE_COLOR[n.Type] || 'default'} />
                                    <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto !important' }}>{n.Timestamp}</Typography>
                                </Stack>
                                <Typography variant="body2" fontWeight={isRead ? 400 : 600}>{n.Message}</Typography>
                            </Paper>
                        )
                    })}
                </Stack>
            )}

            {totalPages > 1 && <Box display="flex" justifyContent="center" mt={3}><Pagination count={totalPages} page={page} onChange={(_, p) => setPage(p)} color="primary" /></Box>}
        </Box>
    )
}
