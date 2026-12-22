import { serve } from '../wire/api.js'
import { openWire } from '../wire/env.js'

/* The board: /api/board. */
export default { fetch: (req: Request): Promise<Response> => serve('board', req, openWire()) }
