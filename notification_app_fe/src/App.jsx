import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom'
import { AppBar, Toolbar, Typography, Button, Box, Container } from '@mui/material'
import AllNotifications from './pages/AllNotifications'
import PriorityInbox from './pages/PriorityInbox'

function Navbar() {
    const location = useLocation()
    return (
        <AppBar position="static" color="primary">
            <Toolbar>
                <Typography variant="h6" sx={{ flexGrow: 1 }}>
                    Campus Notifications
                </Typography>
                <Button
                    color="inherit"
                    component={Link}
                    to="/"
                    variant={location.pathname === '/' ? 'outlined' : 'text'}
                    sx={{ mr: 1 }}
                >
                    All Notifications
                </Button>
                <Button
                    color="inherit"
                    component={Link}
                    to="/priority"
                    variant={location.pathname === '/priority' ? 'outlined' : 'text'}
                >
                    Priority Inbox
                </Button>
            </Toolbar>
        </AppBar>
    )
}

function App() {
    return (
        <BrowserRouter>
            <Navbar />
            <Box sx={{ minHeight: '100vh', py: 2 }}>
                <Container maxWidth="md">
                    <Routes>
                        <Route path="/" element={<AllNotifications />} />
                        <Route path="/priority" element={<PriorityInbox />} />
                    </Routes>
                </Container>
            </Box>
        </BrowserRouter>
    )
}

export default App
