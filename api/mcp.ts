import { openWire } from '../wire/env.js'
import { handleMcp } from '../wire/mcp.js'

/* Where Claude connects: /api/mcp. */
export default { fetch: (req: Request): Promise<Response> => handleMcp(req, openWire()) }
