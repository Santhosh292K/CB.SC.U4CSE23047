import { useState, useEffect } from 'react'
import axios from 'axios'
import { Box, Typography, Paper, Chip, Select, MenuItem, FormControl, InputLabel, Slider, CircularProgress, Alert, Stack } from '@mui/material'
import { BASE_URL, authHeader } from '../config'
import { log } from '../logger'
const TYPE_COLOR = { Placement: 'success', Event: 'info', Result: 'warning' }
const TYPE_WEIGHT = { Placement: 3, Result: 2, Event: 1 }

function getScore(n, oldest, newest) {
    const ts = new Date(n.Timestamp).getTime()
    const recency = newest === oldest ? 1 : (ts - oldest) / (newest - oldest)
    const weight = TYPE_WEIGHT[n.Type] ?? 1
    return (weight / 3) * 60 + recency * 40
}

export default function PriorityInbox() {
    const [all, setAll] = useState([])
    const [topN, setTopN] = useState(10)
    const [typeFilter, setTypeFilter] = useState('')
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [warning, setWarning] = useState('')
    useEffect(() => {
        async function fetch() {
            setLoading(true); setError(''); setWarning('')
            try {
                await log('info', 'page', 'Priority inbox opened – fetching all notifications')
                const pageSize = 10, maxPages = 10
                const collected = []
                for (let page = 1; page <= maxPages; page++) {
                    try {
                        const res = await axios.get(`${BASE_URL}/notifications`, {
                            headers: authHeader(),
                            params: { page, limit: pageSize },
                            timeout: 8000
                        })
                        const items = res.data.notifications || []
                        collected.push(...items)
                        if (items.length < pageSize) break
                    } catch (err) {
                        const msg = err.response?.data?.message || err.message
                        setWarning(`Loaded ${collected.length}. Stopped early: ${msg}`)
                        await log('warn', 'api', `Priority paging stopped page=${page}: ${msg}`)
                        break
                    }
                }
                if (collected.length === 0) {
                    setError('Failed to load: No notifications fetched from API.')
                    return
                }
                setAll(collected)
                await log('info', 'page', `Priority loaded ${collected.length} notifications`)
            } catch (err) {
                const msg = err.response?.data?.message || err.message
                setError('Failed to load: ' + msg)
                await log('error', 'api', 'Priority fetch failed: ' + msg)
            } finally { setLoading(false) }
        }
        fetch()
    }, [])

    const filtered = typeFilter ? all.filter(n => n.Type === typeFilter) : all
    const timestamps = filtered.map(n => new Date(n.Timestamp).getTime())
    const oldest = Math.min(...timestamps) || 0
    const newest = Math.max(...timestamps) || 0
    const top = filtered
        .map(n => ({ item: n, score: getScore(n, oldest, newest) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, topN)
    return (
        <Box>
            <Stack direction="row" justifyContent="space-between" alignItems="center" mb={2}>
                <Box>
                    <Typography variant="h5">Priority Inbox</Typography>
                    <Typography variant="body2" color="text.secondary">Top {topN} by type + recency</Typography>
                </Box>
                <Stack direction="row" spacing={2} alignItems="center">
                    <FormControl size="small" sx={{ minWidth: 130 }}>
                        <InputLabel>Type</InputLabel>
                        <Select value={typeFilter} label="Type" onChange={e => setTypeFilter(e.target.value)}>
                            <MenuItem value="">All</MenuItem>
                            <MenuItem value="Placement">Placement</MenuItem>
                            <MenuItem value="Result">Result</MenuItem>
                            <MenuItem value="Event">Event</MenuItem>
                        </Select>
                    </FormControl>
                    <Box sx={{ width: 160 }}>
                        <Typography variant="caption" color="text.secondary">Top N: {topN}</Typography>
                        <Slider value={topN} min={5} max={50} step={5} onChange={(_, v) => setTopN(v)} size="small" />
                    </Box>
                </Stack>
            </Stack>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            {warning && <Alert severity="warning" sx={{ mb: 2 }}>{warning}</Alert>}
            {loading && <Box textAlign="center" py={6}><CircularProgress /></Box>}
            {!loading && top.length === 0 && <Alert severity="info">No notifications found.</Alert>}
            {!loading && top.length > 0 && (
                <Stack spacing={1}>
                    {top.map(({ item: n, score }, idx) => (
                        <Paper key={n.ID} variant="outlined" sx={{ borderLeft: '3px solid #f5a623', p: 1.25 }}>
                            <Stack direction="row" alignItems="center" spacing={1} mb={0.5}>
                                <Chip label={`#${idx + 1}`} size="small" variant="outlined" />
                                <Chip label={n.Type} size="small" color={TYPE_COLOR[n.Type] || 'default'} />
                                <Chip label={`Score ${score.toFixed(1)}`} size="small" variant="outlined" />
                                <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto !important' }}>
                                    {n.Timestamp}
                                </Typography>
                            </Stack>
                            <Typography variant="body2" fontWeight={600}>{n.Message}</Typography>
                        </Paper>
                    ))}
                </Stack>
            )}
        </Box>
    )
}
