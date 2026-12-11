import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/jetbrains-mono/wght.css'
import '@fontsource-variable/public-sans/wght.css'
import '@fontsource-variable/sofia-sans-semi-condensed/wght.css'
import '@fontsource-variable/manrope/wght.css'
import '@fontsource-variable/fraunces/wght.css'
import './home/home.css'
import { Home } from './home/Home'

/** The new home. It never loads src/index.css or Tailwind: those belong to /classic/. */
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Home />
  </StrictMode>,
)
