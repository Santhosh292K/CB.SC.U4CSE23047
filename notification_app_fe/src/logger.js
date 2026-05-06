import axios from 'axios'
import { LOG_URL, authHeader } from './config'

export async function log(level, pkg, message) {
    try {
        await axios.post(LOG_URL, {
            stack: 'frontend',
            level,
            package: pkg,
            message
        }, { headers: authHeader() })
    } catch {
        // silent fail
    }
}
