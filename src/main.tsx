import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/jetbrains-mono/wght.css'
import '@fontsource-variable/public-sans/wght.css'
import '@fontsource-variable/sofia-sans-semi-condensed/wght.css'
import '@fontsource-variable/manrope/wght.css'
import './home/home.css'
import { Home } from './home/Home'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Home />
  </StrictMode>,
)
