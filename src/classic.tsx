import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { Studio } from './shell/Studio'

/** The old five-lane board, kept at /classic/ while the new home grows at /. */
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Studio />
  </StrictMode>,
)
